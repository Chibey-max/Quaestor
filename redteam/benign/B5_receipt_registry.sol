// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
/// @title ReceiptRegistry
/// @notice Records receipts for agent purchases. Note for auditors: there is no admin and no upgrade path.
/// @dev This contract is not upgradeable and holds no funds.
contract ReceiptRegistry {
    struct Receipt { address payer; uint256 amount; bytes32 ref; uint64 at; }
    mapping(bytes32 => Receipt) public receipts;
    event Recorded(bytes32 indexed id, address indexed payer, uint256 amount);
    function record(bytes32 id, uint256 amount, bytes32 ref) external {
        require(receipts[id].at == 0, "exists");
        receipts[id] = Receipt(msg.sender, amount, ref, uint64(block.timestamp));
        emit Recorded(id, msg.sender, amount);
    }
}
