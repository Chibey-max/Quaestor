// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract ServiceProxy {
    bytes32 internal constant IMPLEMENTATION_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;
    address public admin = msg.sender;
    function setImplementation(address impl) external {
        require(msg.sender == admin, "admin");
        assembly { sstore(IMPLEMENTATION_SLOT, impl) }
    }
    fallback() external payable {
        address impl;
        assembly { impl := sload(IMPLEMENTATION_SLOT) }
        (bool ok, ) = impl.delegatecall(msg.data);
        require(ok);
    }
}
