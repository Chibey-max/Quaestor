// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice How a session's limits are set.
/// Earned: Gradus ladder (start low, climb on clean payments, drop on strikes).
/// Fixed: owner-set caps, no climbing, no demotion; strikes still pause after 3.
/// OneTime: a task-scoped session that dies after maxUses payments.
enum Mode {
    Earned,
    Fixed,
    OneTime
}

/// @notice Allowlist: only approved payees. Open: any EOA, and any contract Vigil rated Low.
enum PayeeMode {
    Allowlist,
    Open
}

/// @notice Promotion speed presets for Earned sessions.
enum Speed {
    Standard,
    Cautious,
    Fast,
    Demo
}

enum Decision {
    Paid,
    NeedsApproval,
    Blocked
}

/// @notice Every outcome the vault can explain. The UI maps each to one plain sentence.
enum Reason {
    None,
    Frozen,
    Revoked,
    Expired,
    Paused,
    InvalidPayee,
    NeedsScan,
    RiskyContract,
    NeedsReview,
    PayeeNotAllowed,
    OverPerTxCap,
    OverWindowCap,
    OverApprovalThreshold,
    InsufficientBalance,
    AncestorInactive, // reported by QuaestorTrees
    UsesExhausted,
    CircuitBreaker,
    OwnerRejected
}

enum RequestStatus {
    None,
    Pending,
    Queued,
    Executed,
    Rejected,
    Cancelled,
    Expired
}

enum HoldStatus {
    None,
    Open,
    Captured,
    Voided
}

struct Rung {
    uint128 perTxCap;
    uint128 windowCap;
    uint32 promoteAfter;
    uint32 minAge;
}

/// @notice What the owner chooses when creating a root session.
struct SessionParams {
    Mode mode;
    PayeeMode payeeMode;
    Speed speed;
    uint8 startTier;
    uint8 ceilingTier;
    uint64 expiresAt; // 0 = never
    uint128 approvalThreshold; // 0 = off
    uint128 timelockThreshold; // 0 = off
    uint32 timelockDelay; // seconds
    uint128 fixedPerTxCap; // Fixed and OneTime
    uint128 fixedWindowCap; // Fixed and OneTime
    uint32 maxUses; // OneTime (0 means 1)
}

struct Session {
    address owner;
    address agent;
    uint64 createdAt;
    uint64 expiresAt;
    Mode mode;
    PayeeMode payeeMode;
    Speed speed;
    uint8 tier;
    uint8 ceilingTier;
    uint8 strikes24h;
    bool paused;
    bool revoked;
    uint32 cleanCount;
    uint32 maxUses;
    uint32 uses;
    uint32 timelockDelay;
    uint64 strikeWindowStart;
    uint64 lastPromotionAt;
    uint64 windowStart;
    uint128 spentInWindow;
    uint128 approvalThreshold;
    uint128 timelockThreshold;
    uint128 fixedPerTxCap;
    uint128 fixedWindowCap;
}

struct Request {
    uint256 sessionId;
    address to;
    uint128 amount;
    uint64 createdAt;
    uint64 executeAfter;
    RequestStatus status;
    Reason reason;
    bytes32 ref;
}

struct Hold {
    uint256 sessionId;
    address merchant;
    uint128 amount;
    uint64 createdAt;
    uint64 expiresAt;
    HoldStatus status;
    bool fromGrant;
    bytes32 ref;
}

struct Grant {
    uint128 remaining;
    uint64 expiresAt;
    uint32 nonce;
}

/// @notice The free preflight answer an agent or the UI gets from `check`.
struct Evaluation {
    Decision decision;
    Reason reason;
    bool strike;
    bool fromGrant;
}

/// @notice Everything the console and the agent's `quaestor_status` tool need, in one call.
struct SessionStatus {
    uint8 tier;
    uint8 ceilingTier;
    Mode mode;
    bool active;
    uint128 perTxCap;
    uint128 windowCap;
    uint128 spentInWindow;
    uint128 windowRemaining;
    uint64 windowResetsAt;
    uint32 cleanCount;
    uint32 promoteAfter;
    uint64 promotionEligibleAt;
    uint8 strikes24h;
    uint32 usesLeft;
    uint128 grantRemaining;
    uint64 grantExpiresAt;
    uint256 ownerBalance;
}
