use anchor_lang::prelude::*;

// This is your program's public key and it will update
// automatically when you build the project.
declare_id!("FR9zHCmJkHMCmHr4vGdfphimmSfxpoGCuHMjGJr8Cmbq");

use anchor_lang::system_program::{self, Transfer};

pub const WEEK_SECONDS: i64 = 7 * 24 * 60 * 60;

#[program]
pub mod tend {
    use super::*;

    // The team creates the shared pool once and sets the payout size.
    pub fn init_pool(ctx: Context<InitPool>, payout_lamports: u64) -> Result<()> {
        let pool = &mut ctx.accounts.pool;
        pool.admin = ctx.accounts.admin.key();
        pool.payout_lamports = payout_lamports;
        pool.members = 0;
        pool.payouts_made = 0;
        Ok(())
    }

    // Anyone can add money to the pool.
    pub fn fund_pool(ctx: Context<FundPool>, amount: u64) -> Result<()> {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.funder.to_account_info(),
                    to: ctx.accounts.pool.to_account_info(),
                },
            ),
            amount,
        )
    }

    // A member pays for cover. Their policy is saved on-chain.
    pub fn buy_cover(ctx: Context<BuyCover>, zone_id: u8, threshold_mm: u16, weeks: u8) -> Result<()> {
        require!(weeks >= 1 && weeks <= 12, TendError::BadWeeks);
        let total = weekly_price(threshold_mm)?
            .checked_mul(weeks as u64)
            .ok_or(TendError::BadWeeks)?;
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.member.to_account_info(),
                    to: ctx.accounts.pool.to_account_info(),
                },
            ),
            total,
        )?;
        let now = Clock::get()?.unix_timestamp;
        let policy = &mut ctx.accounts.policy;
        policy.owner = ctx.accounts.member.key();
        policy.zone_id = zone_id;
        policy.threshold_mm = threshold_mm;
        policy.expires_at = now + (weeks as i64) * WEEK_SECONDS;
        policy.last_paid_day = 0;
        policy.total_paid = 0;
        ctx.accounts.pool.members += 1;
        Ok(())
    }

    // A member adds more weeks to the cover they already have.
    pub fn extend_cover(ctx: Context<ExtendCover>, weeks: u8) -> Result<()> {
        require!(weeks >= 1 && weeks <= 12, TendError::BadWeeks);
        let total = weekly_price(ctx.accounts.policy.threshold_mm)?
            .checked_mul(weeks as u64)
            .ok_or(TendError::BadWeeks)?;
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.member.to_account_info(),
                    to: ctx.accounts.pool.to_account_info(),
                },
            ),
            total,
        )?;
        let now = Clock::get()?.unix_timestamp;
        let policy = &mut ctx.accounts.policy;
        let start = if policy.expires_at > now { policy.expires_at } else { now };
        policy.expires_at = start + (weeks as i64) * WEEK_SECONDS;
        Ok(())
    }

    // Only the admin can record how much rain fell. One reading per zone and day.
    pub fn report_rain(ctx: Context<ReportRain>, zone_id: u8, day: u32, mm: u16) -> Result<()> {
        let report = &mut ctx.accounts.rain_report;
        report.zone_id = zone_id;
        report.day = day;
        report.mm = mm;
        Ok(())
    }

    // Pays the member if the rules are met. Anyone can trigger it,
    // so the app can do it for members automatically.
    pub fn claim_payout(ctx: Context<ClaimPayout>, zone_id: u8, day: u32) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let payout = ctx.accounts.pool.payout_lamports;
        {
            let policy = &ctx.accounts.policy;
            let report = &ctx.accounts.rain_report;
            require!(policy.zone_id == zone_id, TendError::WrongZone);
            require!(policy.expires_at > now, TendError::CoverExpired);
            require!(report.mm >= policy.threshold_mm, TendError::NotEnoughRain);
            require!(policy.last_paid_day < day, TendError::AlreadyPaid);
        }
        let owner_info = ctx.accounts.owner.to_account_info();
        pay_from_pool(&ctx.accounts.pool, &owner_info, payout)?;
        let policy = &mut ctx.accounts.policy;
        policy.last_paid_day = day;
        policy.total_paid += payout;
        ctx.accounts.pool.payouts_made += 1;
        Ok(())
    }
}

// Test prices in lamports (1 SOL = 1,000,000,000 lamports) per week.
fn weekly_price(threshold_mm: u16) -> Result<u64> {
    match threshold_mm {
        20 => Ok(8_000_000),
        35 => Ok(5_000_000),
        50 => Ok(3_000_000),
        _ => err!(TendError::BadThreshold),
    }
}

fn pay_from_pool(pool: &Account<Pool>, to: &AccountInfo, amount: u64) -> Result<()> {
    let pool_info = pool.to_account_info();
    let min_rent = Rent::get()?.minimum_balance(pool_info.data_len());
    let available = pool_info.lamports().saturating_sub(min_rent);
    require!(available >= amount, TendError::PoolTooLow);
    **pool_info.try_borrow_mut_lamports()? -= amount;
    **to.try_borrow_mut_lamports()? += amount;
    Ok(())
}

#[account]
#[derive(InitSpace)]
pub struct Pool {
    pub admin: Pubkey,
    pub payout_lamports: u64,
    pub members: u32,
    pub payouts_made: u32,
}

#[account]
#[derive(InitSpace)]
pub struct Policy {
    pub owner: Pubkey,
    pub zone_id: u8,
    pub threshold_mm: u16,
    pub expires_at: i64,
    pub last_paid_day: u32,
    pub total_paid: u64,
}

#[account]
#[derive(InitSpace)]
pub struct RainReport {
    pub zone_id: u8,
    pub day: u32,
    pub mm: u16,
}

#[derive(Accounts)]
pub struct InitPool<'info> {
    #[account(init, payer = admin, space = 8 + Pool::INIT_SPACE, seeds = [b"pool"], bump)]
    pub pool: Account<'info, Pool>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct FundPool<'info> {
    #[account(mut, seeds = [b"pool"], bump)]
    pub pool: Account<'info, Pool>,
    #[account(mut)]
    pub funder: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct BuyCover<'info> {
    #[account(mut, seeds = [b"pool"], bump)]
    pub pool: Account<'info, Pool>,
    #[account(init, payer = member, space = 8 + Policy::INIT_SPACE,
        seeds = [b"policy", member.key().as_ref()], bump)]
    pub policy: Account<'info, Policy>,
    #[account(mut)]
    pub member: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ExtendCover<'info> {
    #[account(mut, seeds = [b"pool"], bump)]
    pub pool: Account<'info, Pool>,
    #[account(mut, seeds = [b"policy", member.key().as_ref()], bump, has_one = owner @ TendError::WrongOwner)]
    pub policy: Account<'info, Policy>,
    /// CHECK: checked against the policy through has_one
    pub owner: UncheckedAccount<'info>,
    #[account(mut, address = owner.key())]
    pub member: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(zone_id: u8, day: u32)]
pub struct ReportRain<'info> {
    #[account(seeds = [b"pool"], bump, has_one = admin)]
    pub pool: Account<'info, Pool>,
    #[account(init, payer = admin, space = 8 + RainReport::INIT_SPACE,
        seeds = [b"rain".as_ref(), zone_id.to_le_bytes().as_ref(), day.to_le_bytes().as_ref()], bump)]
    pub rain_report: Account<'info, RainReport>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(zone_id: u8, day: u32)]
pub struct ClaimPayout<'info> {
    #[account(mut, seeds = [b"pool"], bump)]
    pub pool: Account<'info, Pool>,
    #[account(mut, seeds = [b"policy", policy.owner.as_ref()], bump)]
    pub policy: Account<'info, Policy>,
    #[account(seeds = [b"rain", &[zone_id], &day.to_le_bytes()], bump)]
    pub rain_report: Account<'info, RainReport>,
    /// CHECK: must be the policy owner, which is checked by the address constraint
    #[account(mut, address = policy.owner)]
    pub owner: UncheckedAccount<'info>,
    pub cranker: Signer<'info>,
}

#[error_code]
pub enum TendError {
    #[msg("Choose between 1 and 12 weeks")]
    BadWeeks,
    #[msg("Rain level must be 20, 35 or 50 mm")]
    BadThreshold,
    #[msg("This cover is for a different area")]
    WrongZone,
    #[msg("Your cover has ended")]
    CoverExpired,
    #[msg("Not enough rain for a payout")]
    NotEnoughRain,
    #[msg("Already paid for this day")]
    AlreadyPaid,
    #[msg("The pool is too low right now")]
    PoolTooLow,
    #[msg("This is not your policy")]
    WrongOwner,
}
