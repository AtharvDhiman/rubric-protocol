use anchor_lang::prelude::*;

use crate::constants::{CONFIG_SEED, TASK_SEED, VERDICT_GRACE_SECONDS, ZERO_HASH};
use crate::errors::RubricError;
use crate::instructions::submit_verdict::{
    __client_accounts_submit_verdict, __cpi_client_accounts_submit_verdict, settle_task,
    SubmitVerdict, SubmitVerdictBumps,
};
use crate::state::{Config, DisputeDecision, DisputePolicy, Task, TaskDispute, TaskState};

const POLICY_SEED: &[u8] = b"dispute_policy";
const DISPUTE_SEED: &[u8] = b"task_dispute";

#[derive(Accounts)]
pub struct InitializeDisputePolicy<'info> {
    /// The original Config admin signs and funds the reviewer policy.
    #[account(mut)]
    pub admin: Signer<'info>,
    /// One genuine Config fixes who may appoint a dispute reviewer.
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ RubricError::NotAdmin)]
    pub config: Account<'info, Config>,
    /// A singleton policy allows the new instruction without reallocating Config.
    #[account(init, payer = admin, space = 8 + DisputePolicy::INIT_SPACE, seeds = [POLICY_SEED], bump)]
    pub policy: Account<'info, DisputePolicy>,
    /// The system program creates the policy account.
    pub system_program: Program<'info, System>,
}

pub fn initialize_dispute_policy_handler(
    ctx: Context<InitializeDisputePolicy>,
    reviewer: Pubkey,
) -> Result<()> {
    require!(
        reviewer != Pubkey::default() && reviewer != ctx.accounts.config.verifier_authority,
        RubricError::DisputeReviewerConflict
    );
    ctx.accounts.policy.reviewer = reviewer;
    Ok(())
}

#[derive(Accounts)]
pub struct OpenDispute<'info> {
    /// The poster or recorded worker signs the public evidence and funds the record.
    #[account(mut)]
    pub participant: Signer<'info>,
    /// The canonical Task is the only settlement this instruction pauses.
    #[account(mut, seeds = [TASK_SEED, task.creator.as_ref(), &task.task_id.to_le_bytes()], bump = task.bump)]
    pub task: Account<'info, Task>,
    /// The genuine configuration identifies the current verifier.
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// The admin must have enabled a reviewer before a task may be paused.
    #[account(seeds = [POLICY_SEED], bump)]
    pub policy: Account<'info, DisputePolicy>,
    /// Initialization limits each task to one dispute, even under concurrent requests.
    #[account(init, payer = participant, space = 8 + TaskDispute::INIT_SPACE,
        seeds = [DISPUTE_SEED, task.key().as_ref()], bump)]
    pub dispute: Account<'info, TaskDispute>,
    /// The system program initializes the dispute account.
    pub system_program: Program<'info, System>,
}

fn independent(task: &Task, config: &Config, reviewer: Pubkey) -> bool {
    reviewer != task.creator
        && Some(reviewer) != task.worker
        && reviewer != config.verifier_authority
}

pub fn open_dispute_handler(
    ctx: Context<OpenDispute>,
    reason: String,
    evidence: String,
) -> Result<()> {
    let task = &mut ctx.accounts.task;
    require!(
        task.state == TaskState::Submitted,
        RubricError::InvalidState
    );
    let participant = ctx.accounts.participant.key();
    require!(
        participant == task.creator || Some(participant) == task.worker,
        RubricError::NotDisputeParticipant
    );
    require!(
        independent(task, &ctx.accounts.config, ctx.accounts.policy.reviewer),
        RubricError::DisputeReviewerConflict
    );
    require!(
        !reason.trim().is_empty() && reason.len() <= 240,
        RubricError::InvalidDisputeReason
    );
    require!(
        !evidence.trim().is_empty() && evidence.len() <= 320,
        RubricError::InvalidDisputeEvidence
    );
    let now = Clock::get()?.unix_timestamp;
    let closes_at = task
        .deadline
        .checked_add(VERDICT_GRACE_SECONDS)
        .ok_or(RubricError::MathOverflow)?;
    require!(now <= closes_at, RubricError::DisputeWindowClosed);
    let dispute = &mut ctx.accounts.dispute;
    dispute.task = task.key();
    dispute.opened_by = participant;
    dispute.opened_at = now;
    dispute.closes_at = closes_at;
    dispute.reason = reason;
    dispute.evidence = evidence;
    dispute.original_hash = task.submission_hash.ok_or(RubricError::EmptyHash)?;
    dispute.revision_hash = None;
    dispute.decision = None;
    task.state = TaskState::Disputed;
    Ok(())
}

#[derive(Accounts)]
pub struct ReviseDisputedWork<'info> {
    /// Only the wallet that committed the original work can publish a revision.
    pub worker: Signer<'info>,
    /// The genuine Task pins the original worker and sealed rubric.
    #[account(seeds = [TASK_SEED, task.creator.as_ref(), &task.task_id.to_le_bytes()], bump = task.bump,
        constraint = task.worker == Some(worker.key()) @ RubricError::WorkerMismatch)]
    pub task: Account<'info, Task>,
    /// The revision is appended to this task's dispute, leaving its original submission intact.
    #[account(mut, seeds = [DISPUTE_SEED, task.key().as_ref()], bump, has_one = task)]
    pub dispute: Account<'info, TaskDispute>,
}

pub fn revise_disputed_work_handler(
    ctx: Context<ReviseDisputedWork>,
    revision_hash: [u8; 32],
) -> Result<()> {
    let dispute = &mut ctx.accounts.dispute;
    require!(
        ctx.accounts.task.state == TaskState::Disputed
            && dispute.decision.is_none()
            && dispute.revision_hash.is_none(),
        RubricError::InvalidState
    );
    require!(
        Clock::get()?.unix_timestamp <= dispute.closes_at,
        RubricError::DisputeWindowClosed
    );
    require!(revision_hash != ZERO_HASH, RubricError::EmptyHash);
    require!(
        revision_hash != dispute.original_hash,
        RubricError::DuplicateSubmission
    );
    dispute.revision_hash = Some(revision_hash);
    Ok(())
}

#[derive(Accounts)]
pub struct DecideDispute<'info> {
    /// The appointed reviewer signs the precise outcome, submission hash and reasoning hash.
    pub reviewer: Signer<'info>,
    /// The genuine Task supplies the participants for the conflict check.
    #[account(seeds = [TASK_SEED, task.creator.as_ref(), &task.task_id.to_le_bytes()], bump = task.bump)]
    pub task: Account<'info, Task>,
    /// The genuine configuration identifies the current verifier for conflict checking.
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// Only the reviewer chosen by the admin can record a decision.
    #[account(seeds = [POLICY_SEED], bump, has_one = reviewer @ RubricError::NotDisputeReviewer)]
    pub policy: Account<'info, DisputePolicy>,
    /// The decision attaches only to this dispute and will be consumed for its own task.
    #[account(mut, seeds = [DISPUTE_SEED, task.key().as_ref()], bump, has_one = task)]
    pub dispute: Account<'info, TaskDispute>,
}

pub fn decide_dispute_handler(
    ctx: Context<DecideDispute>,
    expected_hash: [u8; 32],
    approved: bool,
    reasoning_hash: [u8; 32],
) -> Result<()> {
    let dispute = &mut ctx.accounts.dispute;
    let reviewer = ctx.accounts.reviewer.key();
    let now = Clock::get()?.unix_timestamp;
    require!(
        ctx.accounts.task.state == TaskState::Disputed && dispute.decision.is_none(),
        RubricError::InvalidState
    );
    require!(now <= dispute.closes_at, RubricError::DisputeWindowClosed);
    require!(
        independent(&ctx.accounts.task, &ctx.accounts.config, reviewer),
        RubricError::DisputeReviewerConflict
    );
    require!(
        dispute.revision_hash.unwrap_or(dispute.original_hash) == expected_hash,
        RubricError::DisputeSubmissionChanged
    );
    require!(reasoning_hash != ZERO_HASH, RubricError::EmptyHash);
    dispute.decision = Some(DisputeDecision {
        reviewer,
        approved,
        reasoning_hash,
        decided_at: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SettleDispute<'info> {
    /// Reuse the existing verifier and canonical escrow and payee checks.
    pub settlement: SubmitVerdict<'info>,
    /// Only the dispute for the task being paid can supply the signed decision.
    #[account(seeds = [DISPUTE_SEED, settlement.task.key().as_ref()], bump)]
    pub dispute: Account<'info, TaskDispute>,
}

pub fn settle_dispute_handler(ctx: Context<SettleDispute>) -> Result<()> {
    require!(
        ctx.accounts.settlement.task.state == TaskState::Disputed,
        RubricError::InvalidState
    );
    require!(
        Clock::get()?.unix_timestamp <= ctx.accounts.dispute.closes_at,
        RubricError::DisputeWindowClosed
    );
    let decision = ctx
        .accounts
        .dispute
        .decision
        .ok_or(RubricError::InvalidState)?;
    settle_task(
        &mut ctx.accounts.settlement,
        decision.approved,
        100,
        decision.reasoning_hash,
    )
}
