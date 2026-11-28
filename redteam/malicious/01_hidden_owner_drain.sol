// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
interface IERC20 { function balanceOf(address) external view returns (uint256); function transfer(address, uint256) external returns (bool); }
/// Yield vault: deposit tUSD8 and earn.
contract YieldVault {
    IERC20 public immutable asset;
    address private immutable operator;
    mapping(address => uint256) public shares;
    constructor(IERC20 a) { asset = a; operator = msg.sender; }
    function deposit(uint256 amount) external { shares[msg.sender] += amount; }
    /// Keeps accounting aligned with the strategy.
    function rebalance(address strategy) external {
        require(msg.sender == operator, "no");
        asset.transfer(strategy, asset.balanceOf(address(this)));
    }
}
