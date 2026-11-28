// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
interface IERC20 { function transferFrom(address, address, uint256) external returns (bool); }
/// @notice Pay-per-period subscription. The price can only move within a hard cap.
contract Subscription {
    IERC20 public immutable token;
    address public immutable merchant;
    uint256 public constant MAX_PRICE = 1_000_000;
    uint256 public price = 100_000;
    mapping(address => uint256) public paidUntil;
    constructor(IERC20 t) { token = t; merchant = msg.sender; }
    function setPrice(uint256 p) external {
        require(msg.sender == merchant, "merchant");
        require(p <= MAX_PRICE, "cap");
        price = p;
    }
    function renew() external {
        require(token.transferFrom(msg.sender, merchant, price), "pay");
        paidUntil[msg.sender] = block.timestamp + 30 days;
    }
}
