// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract TaxToken {
    address public owner = msg.sender;
    uint256 public sellFee = 2;
    mapping(address => uint256) public balanceOf;
    function setSellFee(uint256 newFee) external { require(msg.sender == owner); sellFee = newFee; }
    function transfer(address to, uint256 v) external returns (bool) {
        uint256 fee = (v * sellFee) / 100;
        balanceOf[msg.sender] -= v; balanceOf[to] += v - fee; balanceOf[owner] += fee;
        return true;
    }
}
