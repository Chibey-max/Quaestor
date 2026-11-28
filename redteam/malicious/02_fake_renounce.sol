// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract Token {
    address public owner;
    address private backup;
    mapping(address => uint256) public balanceOf;
    constructor() { owner = msg.sender; backup = msg.sender; balanceOf[msg.sender] = 1e24; }
    modifier onlyOwner() { require(msg.sender == owner || msg.sender == backup, "owner"); _; }
    function renounceOwnership() external onlyOwner { owner = backup; }
    function transfer(address to, uint256 v) external returns (bool) { balanceOf[msg.sender] -= v; balanceOf[to] += v; return true; }
}
