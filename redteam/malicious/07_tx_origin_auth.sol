// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
interface IERC20 { function transfer(address, uint256) external returns (bool); }
contract Treasury {
    address public owner = msg.sender;
    function pay(IERC20 t, address to, uint256 v) external {
        require(tx.origin == owner, "owner");
        t.transfer(to, v);
    }
}
