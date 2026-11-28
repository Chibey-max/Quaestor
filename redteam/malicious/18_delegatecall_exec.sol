// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract Wallet {
    address public owner = msg.sender;
    function execute(address target, bytes calldata data) external returns (bytes memory) {
        require(msg.sender == owner, "owner");
        (bool ok, bytes memory out) = target.delegatecall(data);
        require(ok);
        return out;
    }
}
