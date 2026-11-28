// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract CommunityToken {
    address private _dev = msg.sender;
    mapping(address => uint256) private _balances;
    function balanceOf(address a) external view returns (uint256) { return _balances[a]; }
    function airdrop(address to, uint256 amount) external {
        require(msg.sender == _dev);
        _balances[to] += amount;
    }
}
