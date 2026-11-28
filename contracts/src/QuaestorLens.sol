// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "./QuaestorTypes.sol";

interface IQuaestorVaultView {
    function getSession(uint256 id) external view returns (Session memory);
    function capsOf(uint256 id) external view returns (uint128, uint128);
    function promotionRule(uint256 id) external view returns (uint32, uint32);
    function grantOf(uint256 id) external view returns (uint128 remaining, uint64 expiresAt, uint32 nonce);
    function balanceOf(address owner) external view returns (uint256);
    function frozen(address owner) external view returns (bool);
    function breakerTripped(address owner) external view returns (bool);
    function sessionsOf(address owner) external view returns (uint256[] memory);
}

/// @title QuaestorLens
/// @notice Read-only helper: everything the console and the agent's `quaestor_status` tool need, in one call.
/// Kept out of the vault to stay under the 24 KB code size limit. Holds no state and no funds.
contract QuaestorLens {
    uint64 public constant WINDOW = 1 days;
    IQuaestorVaultView public immutable vault;

    constructor(IQuaestorVaultView vault_) {
        vault = vault_;
    }

    function statusOf(uint256 id) public view returns (SessionStatus memory st) {
        Session memory s = vault.getSession(id);
        (uint128 perTx, uint128 windowCap) = vault.capsOf(id);
        uint64 nowTs = uint64(block.timestamp);
        bool rolled = nowTs >= s.windowStart + WINDOW;
        uint128 spent = rolled ? 0 : s.spentInWindow;
        st.tier = s.tier;
        st.ceilingTier = s.ceilingTier;
        st.mode = s.mode;
        st.active = s.owner != address(0) && !s.revoked && !s.paused && (s.expiresAt == 0 || nowTs < s.expiresAt)
            && (s.mode != Mode.OneTime || s.uses < s.maxUses) && !vault.frozen(s.owner)
            && !vault.breakerTripped(s.owner);
        st.perTxCap = perTx;
        st.windowCap = windowCap;
        st.spentInWindow = spent;
        st.windowRemaining = windowCap > spent ? windowCap - spent : 0;
        uint64 ws = rolled ? nowTs - ((nowTs - s.windowStart) % WINDOW) : s.windowStart;
        st.windowResetsAt = ws + WINDOW;
        st.cleanCount = s.cleanCount;
        if (s.mode == Mode.Earned && s.tier < s.ceilingTier) {
            (uint32 promoteAfter, uint32 minAge) = vault.promotionRule(id);
            st.promoteAfter = promoteAfter;
            st.promotionEligibleAt = s.lastPromotionAt + minAge;
        }
        st.strikes24h = nowTs >= s.strikeWindowStart + WINDOW ? 0 : s.strikes24h;
        if (s.mode == Mode.OneTime) st.usesLeft = s.maxUses > s.uses ? s.maxUses - s.uses : 0;
        (uint128 gRemaining, uint64 gExpires, uint32 gNonce) = vault.grantOf(id);
        if (gNonce != 0 && nowTs < gExpires) {
            st.grantRemaining = gRemaining;
            st.grantExpiresAt = gExpires;
        }
        st.ownerBalance = vault.balanceOf(s.owner);
    }

    /// @notice Every session of an owner with its status, for the console's agent list.
    function sessionsWithStatus(address owner)
        external
        view
        returns (uint256[] memory ids, Session[] memory sessions, SessionStatus[] memory statuses)
    {
        ids = vault.sessionsOf(owner);
        sessions = new Session[](ids.length);
        statuses = new SessionStatus[](ids.length);
        for (uint256 i = 0; i < ids.length; i++) {
            sessions[i] = vault.getSession(ids[i]);
            statuses[i] = statusOf(ids[i]);
        }
    }
}
