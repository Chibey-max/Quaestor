// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
interface IERC20 { function balanceOf(address) external view returns (uint256); function transfer(address, uint256) external returns (bool); }
/// @notice A data shop. Buyers pay in tUSD8; the seller withdraws revenue.
contract SimpleShop {
    IERC20 public immutable token;
    address public immutable seller;
    event Withdrawn(uint256 amount);
    constructor(IERC20 t) { token = t; seller = msg.sender; }
    function withdraw() external {
        require(msg.sender == seller, "seller");
        uint256 amount = token.balanceOf(address(this));
        require(token.transfer(seller, token.balanceOf(address(this))), "transfer");
        emit Withdrawn(amount);
    }
}
