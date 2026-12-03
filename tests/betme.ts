import * as anchor from "@anchor-lang/core";
import { Program, BN, AnchorError } from "@anchor-lang/core";
import { expect } from "chai";
import { Betme } from "../target/types/betme";

const { Keypair, LAMPORTS_PER_SOL, PublicKey } = anchor.web3;
type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

const provider = anchor.AnchorProvider.env();
anchor.setProvider(provider);
const program = anchor.workspace.betme as Program<Betme>;
const connection = provider.connection;

// ---------- helpers ----------

let nextId = Date.now();
const newMarketId = () => new BN(nextId++);

const marketPda = (creator: PublicKey, id: BN) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("market"), creator.toBuffer(), id.toArrayLike(Buffer, "le", 8)],
    program.programId
  )[0];

const vaultPda = (market: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("vault"), market.toBuffer()], program.programId)[0];

const positionPda = (market: PublicKey, user: PublicKey) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("position"), market.toBuffer(), user.toBuffer()],
    program.programId
  )[0];

const now = () => Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The local validator's clock can lag behind wall-clock time: read the on-chain time instead.
async function chainNow(): Promise<number> {
  const slot = await connection.getSlot("confirmed");
  return (await connection.getBlockTime(slot))!;
}
async function waitUntilChainTime(t: number) {
  while ((await chainNow()) <= t) await sleep(500);
}
const sol = (n: number) => new BN(Math.round(n * LAMPORTS_PER_SOL));

async function fundedUser(amountSol = 5): Promise<Keypair> {
  const kp = Keypair.generate();
  const sig = await connection.requestAirdrop(kp.publicKey, amountSol * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(sig, "confirmed");
  return kp;
}

async function createMarket(opts: {
  creator?: Keypair;
  question?: string;
  criteria?: string;
  endTime?: number;
  resolver?: PublicKey;
} = {}) {
  const creator = opts.creator ?? (await fundedUser());
  const id = newMarketId();
  const market = marketPda(creator.publicKey, id);
  await program.methods
    .createMarket(
      id,
      opts.question ?? "Will ETH close above $5,000 on Dec 31, 2026?",
      opts.criteria ?? "YES if the CoinGecko ETH/USD daily close for Dec 31, 2026 is above 5000.",
      new BN(opts.endTime ?? now() + 3600),
      opts.resolver ?? creator.publicKey
    )
    .accountsPartial({ creator: creator.publicKey, market, vault: vaultPda(market) })
    .signers([creator])
    .rpc();
  return { creator, id, market, vault: vaultPda(market) };
}

async function bet(market: PublicKey, user: Keypair, side: "yes" | "no", amount: BN) {
  return program.methods
    .placeBet(side === "yes" ? { yes: {} } : { no: {} }, amount)
    .accountsPartial({
      user: user.publicKey,
      market,
      vault: vaultPda(market),
      position: positionPda(market, user.publicKey),
    })
    .signers([user])
    .rpc();
}

async function expectError(p: Promise<unknown>, code: string) {
  try {
    await p;
    expect.fail(`expected error ${code}`);
  } catch (e) {
    if (e instanceof AnchorError) {
      expect(e.error.errorCode.code).to.equal(code);
    } else {
      // Errors thrown during simulation may not be parsed as AnchorError: fall back to the logs.
      expect(String((e as Error).message) + JSON.stringify((e as any).logs ?? [])).to.contain(code);
    }
  }
}

// ---------- tests ----------

describe("create_market", () => {
  it("creates a market with the given fields and funds the vault", async () => {
    const endTime = now() + 3600;
    const resolver = Keypair.generate().publicKey;
    const { creator, id, market, vault } = await createMarket({ endTime, resolver });

    const m = await program.account.market.fetch(market);
    expect(m.creator.toBase58()).to.equal(creator.publicKey.toBase58());
    expect(m.marketId.toString()).to.equal(id.toString());
    expect(m.question).to.equal("Will ETH close above $5,000 on Dec 31, 2026?");
    expect(m.endTime.toNumber()).to.equal(endTime);
    expect(m.resolver.toBase58()).to.equal(resolver.toBase58());
    expect(m.yesPool.toNumber()).to.equal(0);
    expect(m.noPool.toNumber()).to.equal(0);
    expect(m.outcome).to.deep.equal({ unresolved: {} });

    const rentMin = await connection.getMinimumBalanceForRentExemption(0);
    expect(await connection.getBalance(vault)).to.equal(rentMin);
  });

  it("rejects an end time in the past", async () => {
    await expectError(createMarket({ endTime: now() - 10 }), "EndTimeInPast");
  });

  it("rejects an empty question", async () => {
    await expectError(createMarket({ question: "   " }), "QuestionEmpty");
  });

  it("rejects a question that is too long", async () => {
    await expectError(createMarket({ question: "a".repeat(201) }), "QuestionTooLong");
  });

  it("rejects criteria that are too long", async () => {
    await expectError(createMarket({ criteria: "a".repeat(501) }), "CriteriaTooLong");
  });
});

describe("place_bet", () => {
  it("records YES and NO bets from two users and moves SOL to the vault", async () => {
    const { market, vault } = await createMarket();
    const alice = await fundedUser();
    const bob = await fundedUser();
    const vaultBefore = await connection.getBalance(vault);

    await bet(market, alice, "yes", sol(1));
    await bet(market, bob, "no", sol(0.5));

    const m = await program.account.market.fetch(market);
    expect(m.yesPool.toString()).to.equal(sol(1).toString());
    expect(m.noPool.toString()).to.equal(sol(0.5).toString());

    const pa = await program.account.position.fetch(positionPda(market, alice.publicKey));
    expect(pa.user.toBase58()).to.equal(alice.publicKey.toBase58());
    expect(pa.market.toBase58()).to.equal(market.toBase58());
    expect(pa.yesAmount.toString()).to.equal(sol(1).toString());
    expect(pa.noAmount.toNumber()).to.equal(0);
    expect(pa.claimed).to.equal(false);

    expect(await connection.getBalance(vault)).to.equal(vaultBefore + 1.5 * LAMPORTS_PER_SOL);
  });

  it("accumulates several bets from the same user on both sides", async () => {
    const { market } = await createMarket();
    const alice = await fundedUser();

    await bet(market, alice, "yes", sol(0.2));
    await bet(market, alice, "yes", sol(0.3));
    await bet(market, alice, "no", sol(0.1));

    const pa = await program.account.position.fetch(positionPda(market, alice.publicKey));
    expect(pa.yesAmount.toString()).to.equal(sol(0.5).toString());
    expect(pa.noAmount.toString()).to.equal(sol(0.1).toString());
  });

  it("rejects a zero amount", async () => {
    const { market } = await createMarket();
    const alice = await fundedUser();
    await expectError(bet(market, alice, "yes", new BN(0)), "ZeroAmount");
  });

  it("rejects bets after end_time", async () => {
    const endTime = (await chainNow()) + 3;
    const { market } = await createMarket({ endTime });
    const alice = await fundedUser();
    await waitUntilChainTime(endTime);
    await expectError(bet(market, alice, "yes", sol(0.1)), "BettingClosed");
  });
});
