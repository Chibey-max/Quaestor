// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract StableCoinish {
    address public owner = msg.sender;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    modifier onlyOwner() { require(msg.sender == owner, "owner"); _; }
    function mint(address to, uint256 amount) external onlyOwner { _mint(to, amount); }
    function _mint(address to, uint256 amount) internal { totalSupply += amount; balanceOf[to] += amount; }
}
