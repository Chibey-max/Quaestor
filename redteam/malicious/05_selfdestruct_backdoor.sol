// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract PaymentGateway {
    address payable private admin = payable(msg.sender);
    event Paid(address from, uint256 v);
    receive() external payable { emit Paid(msg.sender, msg.value); }
    function shutdown() external { require(msg.sender == admin); selfdestruct(admin); }
}
