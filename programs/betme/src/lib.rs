use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

declare_id!("DNdReMjyLRn3MXX9enxAiUKBiGcd4VzyqhgWEyjaWAKf");

pub const MAX_QUESTION_LEN: usize = 200;
pub const MAX_CRITERIA_LEN: usize = 500;

#[program]
pub mod betme {
    use super::*;

    /// Create a YES/NO market. Question and criteria can never change afterwards.
    pub fn create_market(
        ctx: Context<CreateMarket>,
        market_id: u64,
        question: String,
        resolution_criteria: String,
        end_time: i64,
        resolver: Pubkey,
    ) -> Result<()> {
        require!(!question.trim().is_empty(), BetmeError::QuestionEmpty);
        require!(question.len() <= MAX_QUESTION_LEN, BetmeError::QuestionTooLong);
        require!(!resolution_criteria.trim().is_empty(), BetmeError::CriteriaEmpty);
        require!(
            resolution_criteria.len() <= MAX_CRITERIA_LEN,
            BetmeError::CriteriaTooLong
        );
        let now = Clock::get()?.unix_timestamp;
        require!(end_time > now, BetmeError::EndTimeInPast);

        // Fund the vault with its rent-exempt minimum so it can receive bets of any size
        // and be fully drained by payouts later.
        let rent_min = Rent::get()?.minimum_balance(0);
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.creator.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                },
            ),
            rent_min,
        )?;

        let market = &mut ctx.accounts.market;
        market.creator = ctx.accounts.creator.key();
        market.market_id = market_id;
        market.question = question;
        market.resolution_criteria = resolution_criteria;
        market.created_at = now;
        market.end_time = end_time;
        market.resolver = resolver;
        market.yes_pool = 0;
        market.no_pool = 0;
        market.outcome = Outcome::Unresolved;
        market.bump = ctx.bumps.market;
        market.vault_bump = ctx.bumps.vault;

        emit!(MarketCreated {
            market: market.key(),
            creator: market.creator,
            market_id,
            end_time,
            resolver,
        });
        Ok(())
    }

    /// Bet `amount` lamports on YES or NO, before end_time.
    pub fn place_bet(ctx: Context<PlaceBet>, side: Side, amount: u64) -> Result<()> {
        require!(amount > 0, BetmeError::ZeroAmount);
        let market = &mut ctx.accounts.market;
        require!(
            market.outcome == Outcome::Unresolved,
            BetmeError::MarketAlreadyResolved
        );
        let now = Clock::get()?.unix_timestamp;
        require!(now < market.end_time, BetmeError::BettingClosed);

        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                },
            ),
            amount,
        )?;

        let position = &mut ctx.accounts.position;
        if position.user == Pubkey::default() {
            position.market = market.key();
            position.user = ctx.accounts.user.key();
            position.bump = ctx.bumps.position;
        }

        match side {
            Side::Yes => {
                market.yes_pool = market.yes_pool.checked_add(amount).ok_or(BetmeError::Overflow)?;
                position.yes_amount = position.yes_amount.checked_add(amount).ok_or(BetmeError::Overflow)?;
            }
            Side::No => {
                market.no_pool = market.no_pool.checked_add(amount).ok_or(BetmeError::Overflow)?;
                position.no_amount = position.no_amount.checked_add(amount).ok_or(BetmeError::Overflow)?;
            }
        }

        emit!(BetPlaced {
            market: market.key(),
            user: position.user,
            side,
            amount,
            yes_pool: market.yes_pool,
            no_pool: market.no_pool,
        });
        Ok(())
    }
}

// ---------- Accounts ----------

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        init,
        payer = creator,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", creator.key().as_ref(), &market_id.to_le_bytes()],
        bump
    )]
    pub market: Account<'info, Market>,

    /// System-owned PDA that holds all the SOL bet on this market.
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump)]
    pub vault: SystemAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PlaceBet<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: SystemAccount<'info>,

    #[account(
        init_if_needed,
        payer = user,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub position: Account<'info, Position>,

    pub system_program: Program<'info, System>,
}

// ---------- State ----------

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub creator: Pubkey,
    pub market_id: u64,
    #[max_len(MAX_QUESTION_LEN)]
    pub question: String,
    #[max_len(MAX_CRITERIA_LEN)]
    pub resolution_criteria: String,
    pub created_at: i64,
    pub end_time: i64,
    pub resolver: Pubkey,
    pub yes_pool: u64,
    pub no_pool: u64,
    pub outcome: Outcome,
    pub bump: u8,
    pub vault_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub market: Pubkey,
    pub user: Pubkey,
    pub yes_amount: u64,
    pub no_amount: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Outcome {
    Unresolved,
    Yes,
    No,
    Invalid,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Side {
    Yes,
    No,
}

// ---------- Events ----------

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub market_id: u64,
    pub end_time: i64,
    pub resolver: Pubkey,
}

#[event]
pub struct BetPlaced {
    pub market: Pubkey,
    pub user: Pubkey,
    pub side: Side,
    pub amount: u64,
    pub yes_pool: u64,
    pub no_pool: u64,
}

// ---------- Errors ----------

#[error_code]
pub enum BetmeError {
    #[msg("The question cannot be empty")]
    QuestionEmpty,
    #[msg("The question is too long (max 200 bytes)")]
    QuestionTooLong,
    #[msg("The resolution criteria cannot be empty")]
    CriteriaEmpty,
    #[msg("The resolution criteria are too long (max 500 bytes)")]
    CriteriaTooLong,
    #[msg("The end time must be in the future")]
    EndTimeInPast,
    #[msg("The bet amount must be greater than zero")]
    ZeroAmount,
    #[msg("Betting is closed for this market")]
    BettingClosed,
    #[msg("This market is already resolved")]
    MarketAlreadyResolved,
    #[msg("Arithmetic overflow")]
    Overflow,
}
