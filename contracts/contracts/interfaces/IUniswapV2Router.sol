// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice The part of a Uniswap-V2-style router StakesBuyback uses.
interface IUniswapV2Router {
    /// @return The wrapped native coin (WHYPE on Elysium).
    function WETH() external view returns (address);

    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable;
}
