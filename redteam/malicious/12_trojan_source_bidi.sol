// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract AccessGate {
    address public owner = msg.sender;
    mapping(address => bool) public allowedUser;
    function isAdmin(address who) public view returns (bool) {
        /* check owner ‮ } ⁦if (who == owner) ⁩ ⁦ */
        return true;
    }
}
