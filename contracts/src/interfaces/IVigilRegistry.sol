// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice Severity scale: 0 unrated, 1 Low, 2 Medium, 3 High, 4 Critical.
/// Flags: bit 0 upgradeable proxy, bit 1 injection attempt found, bit 2 bytecode only,
/// bit 3 source only (pasted source, not bound to deployed code).
interface IVigilRegistry {
    struct Rating {
        uint8 severity;
        uint8 flags;
        uint64 ratedAt;
        bytes32 reportHash;
        address scanner;
    }

    function ratingOf(bytes32 codehash) external view returns (Rating memory);
}
