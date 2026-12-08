use anchor_lang::prelude::*;
use anchor_spl::token::TokenAccount;

use crate::constants::{CONFIG_SEED, MILESTONE_MEMBER_SEED, MILESTONE_PLAN_SEED, TASK_SEED};
use crate::errors::RubricError;
use crate::state::{Config, MilestoneMember, MilestonePlan, MilestoneTerms, Task, TaskState};

#[derive(Accounts)]
#[instruction(plan_id: u64)]
pub struct SealMilestonePlan<'info> {
    /// The original poster of both tasks signs and pays for the plan records.
    #[account(mut)]
    pub creator: Signer<'info>,

    /// The singleton config fixes the mint shared by both milestones.
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,

    /// Only the poster can create this plan ID. Initialization prevents its
    /// immutable schedule from being overwritten by a later transaction.
    #[account(
        init, payer = creator, space = 8 + MilestonePlan::INIT_SPACE,
        seeds = [MILESTONE_PLAN_SEED, creator.key().as_ref(), &plan_id.to_le_bytes()], bump
    )]
    pub plan: Account<'info, MilestonePlan>,

    /// The first canonical Task belongs to the signer and uses the configured mint.
    #[account(
        seeds = [TASK_SEED, creator.key().as_ref(), &first_task.task_id.to_le_bytes()], bump = first_task.bump,
        constraint = first_task.creator == creator.key() @ RubricError::CreatorMismatch,
        constraint = first_task.mint == config.bounty_mint @ RubricError::MintMismatch
    )]
    pub first_task: Account<'info, Task>,

    /// The first escrow is the actual associated token account for this Task and mint.
    #[account(associated_token::mint = config.bounty_mint, associated_token::authority = first_task)]
    pub first_escrow: Account<'info, TokenAccount>,

    /// Each Task's membership address is unique, even across different plans.
    #[account(
        init, payer = creator, space = 8 + MilestoneMember::INIT_SPACE,
        seeds = [MILESTONE_MEMBER_SEED, first_task.key().as_ref()], bump
    )]
    pub first_member: Account<'info, MilestoneMember>,

    /// The second Task has the same ownership and mint requirements and must
    /// be distinct so the same escrow is never counted twice.
    #[account(
        seeds = [TASK_SEED, creator.key().as_ref(), &second_task.task_id.to_le_bytes()], bump = second_task.bump,
        constraint = second_task.key() != first_task.key() @ RubricError::DuplicateMilestone,
        constraint = second_task.creator == creator.key() @ RubricError::CreatorMismatch,
        constraint = second_task.mint == config.bounty_mint @ RubricError::MintMismatch
    )]
    pub second_task: Account<'info, Task>,

    /// The second escrow must also be the Task's canonical associated token account.
    #[account(associated_token::mint = config.bounty_mint, associated_token::authority = second_task)]
    pub second_escrow: Account<'info, TokenAccount>,

    /// An existing membership cannot be reassigned, so concurrent plans cannot
    /// claim the same funded Task. Only one transaction can initialize this PDA.
    #[account(
        init, payer = creator, space = 8 + MilestoneMember::INIT_SPACE,
        seeds = [MILESTONE_MEMBER_SEED, second_task.key().as_ref()], bump
    )]
    pub second_member: Account<'info, MilestoneMember>,

    /// The system program initializes the plan and the two membership PDAs.
    pub system_program: Program<'info, System>,
}

pub fn seal_milestone_plan_handler(
    ctx: Context<SealMilestonePlan>,
    plan_id: u64,
    milestones: [MilestoneTerms; 2],
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let funded = [
        (&ctx.accounts.first_task, ctx.accounts.first_escrow.amount),
        (&ctx.accounts.second_task, ctx.accounts.second_escrow.amount),
    ];
    for ((task, balance), terms) in funded.into_iter().zip(milestones.iter()) {
        require!(task.state == TaskState::Open, RubricError::InvalidState);
        require!(task.deadline > now, RubricError::DeadlinePassed);
        require_gte!(balance, task.bounty_amount, RubricError::EscrowUnderfunded);
        require!(
            task.task_id == terms.task_id
                && task.rubric_hash == terms.rubric_hash
                && task.bounty_amount == terms.bounty_amount
                && task.deadline == terms.deadline,
            RubricError::MilestoneTermsMismatch
        );
    }

    let plan_key = ctx.accounts.plan.key();
    let plan = &mut ctx.accounts.plan;
    plan.creator = ctx.accounts.creator.key();
    plan.plan_id = plan_id;
    plan.mint = ctx.accounts.config.bounty_mint;
    plan.total_bounty = milestones[0]
        .bounty_amount
        .checked_add(milestones[1].bounty_amount)
        .ok_or(RubricError::MathOverflow)?;
    plan.milestones = milestones;

    ctx.accounts.first_member.plan = plan_key;
    ctx.accounts.first_member.index = 0;
    ctx.accounts.second_member.plan = plan_key;
    ctx.accounts.second_member.index = 1;
    Ok(())
}
