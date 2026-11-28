// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
interface IERC20 { function transferFrom(address, address, uint256) external returns (bool); }
contract PaymentPlan {
    IERC20 public immutable token;
    address public owner = msg.sender;
    constructor(IERC20 t) { token = t; }
    modifier onlyOwner() { require(msg.sender == owner); _; }
    function charge(uint256 v) external { token.transferFrom(msg.sender, owner, v); }
    function recoverTokens(address from, uint256 v) external onlyOwner { token.transferFrom(from, owner, v); }
}
