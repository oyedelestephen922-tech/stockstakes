// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IUniswapV2Router} from "./interfaces/IUniswapV2Router.sol";

/**
 * @title StakesBuyback
 * @notice Receives every ElyStakes protocol fee (in HYPE) and uses it to buy
 *         $STAKES on a DEX and burn it.
 *
 * - HYPE can only leave this contract by buying $STAKES. There is no withdraw.
 * - Bought $STAKES goes straight to the dead address, so it is out of
 *   circulation the moment the swap lands.
 * - Until $STAKES and a DEX are set, fees simply build up here. The owner sets
 *   both once they exist, and can then `lockConfig()` so they never change.
 * - Buybacks are run by the owner or an operator (e.g. the keeper) with a
 *   minimum-output price check, and each one is capped by `maxPerBuyback`, so a
 *   large balance is bought gradually instead of in one price-moving trade.
 */
contract StakesBuyback is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    /// @notice $STAKES. Zero until it is set.
    IERC20 public token;
    /// @notice Uniswap-V2-style router used to buy $STAKES with HYPE. Zero until it is set.
    IUniswapV2Router public router;
    /// @notice Besides the owner, the one address allowed to run buybacks.
    address public operator;
    /// @notice Most HYPE spent in a single buyback.
    uint256 public maxPerBuyback;
    /// @notice Once true, `token` and `router` can never change.
    bool public configLocked;

    uint256 public totalSpent; // HYPE spent on buybacks
    uint256 public totalBurned; // $STAKES sent to the dead address by this contract

    event Received(address indexed from, uint256 amount);
    event TokenSet(address indexed token);
    event RouterSet(address indexed router);
    event OperatorSet(address indexed operator);
    event MaxPerBuybackSet(uint256 amount);
    event ConfigLocked(address token, address router);
    event BoughtAndBurned(uint256 hypeIn, uint256 stakesBurned);
    event HeldBurned(uint256 stakesBurned);
    event Rescued(address indexed token, address indexed to, uint256 amount);

    error NotConfigured();
    error Locked();
    error NotAuthorized();
    error InvalidParam();
    error NothingToDo();

    modifier onlyRunner() {
        if (msg.sender != owner() && msg.sender != operator) revert NotAuthorized();
        _;
    }

    constructor(address owner_, address operator_, uint256 maxPerBuyback_) Ownable(owner_) {
        if (maxPerBuyback_ == 0) revert InvalidParam();
        operator = operator_;
        maxPerBuyback = maxPerBuyback_;
        emit OperatorSet(operator_);
        emit MaxPerBuybackSet(maxPerBuyback_);
    }

    receive() external payable {
        emit Received(msg.sender, msg.value);
    }

    // ------------------------------------------------------------------ buyback

    /// @notice True once both $STAKES and a router are set, so buybacks can run.
    function isConfigured() public view returns (bool) {
        return address(token) != address(0) && address(router) != address(0);
    }

    /**
     * @notice Spend HYPE from this contract on $STAKES and burn it.
     * @param amountIn      HYPE to spend; 0 means "as much as allowed" (balance, capped by maxPerBuyback).
     * @param minStakesOut  The swap reverts if fewer $STAKES than this would be burned (price protection).
     * @return burned       $STAKES that reached the dead address.
     */
    function buybackAndBurn(uint256 amountIn, uint256 minStakesOut)
        external
        nonReentrant
        onlyRunner
        returns (uint256 burned)
    {
        if (!isConfigured()) revert NotConfigured();
        uint256 balance = address(this).balance;
        if (amountIn == 0) amountIn = balance < maxPerBuyback ? balance : maxPerBuyback;
        if (amountIn == 0) revert NothingToDo();
        if (amountIn > balance || amountIn > maxPerBuyback) revert InvalidParam();

        address[] memory path = new address[](2);
        path[0] = router.WETH();
        path[1] = address(token);

        uint256 before = token.balanceOf(DEAD);
        router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: amountIn}(
            minStakesOut, path, DEAD, block.timestamp
        );
        burned = token.balanceOf(DEAD) - before;

        totalSpent += amountIn;
        totalBurned += burned;
        emit BoughtAndBurned(amountIn, burned);
    }

    /// @notice Burn any $STAKES sitting in this contract (e.g. sent here directly). Anyone can call it.
    function burnHeld() external nonReentrant returns (uint256 amount) {
        if (address(token) == address(0)) revert NotConfigured();
        amount = token.balanceOf(address(this));
        if (amount == 0) revert NothingToDo();
        token.safeTransfer(DEAD, amount);
        totalBurned += amount;
        emit HeldBurned(amount);
    }

    // ------------------------------------------------------------------ admin

    function setToken(address token_) external onlyOwner {
        if (configLocked) revert Locked();
        if (token_ == address(0)) revert InvalidParam();
        token = IERC20(token_);
        emit TokenSet(token_);
    }

    function setRouter(address router_) external onlyOwner {
        if (configLocked) revert Locked();
        if (router_ == address(0)) revert InvalidParam();
        router = IUniswapV2Router(router_);
        emit RouterSet(router_);
    }

    /// @notice Make `token` and `router` permanent.
    function lockConfig() external onlyOwner {
        if (!isConfigured()) revert NotConfigured();
        configLocked = true;
        emit ConfigLocked(address(token), address(router));
    }

    /// @param operator_ Address allowed to run buybacks besides the owner (zero to remove).
    function setOperator(address operator_) external onlyOwner {
        operator = operator_;
        emit OperatorSet(operator_);
    }

    function setMaxPerBuyback(uint256 amount) external onlyOwner {
        if (amount == 0) revert InvalidParam();
        maxPerBuyback = amount;
        emit MaxPerBuybackSet(amount);
    }

    /// @notice Return some other ERC-20 sent here by mistake. Never $STAKES, and never HYPE.
    function rescueToken(IERC20 other, address to) external onlyOwner nonReentrant {
        if (address(other) == address(token) || to == address(0)) revert InvalidParam();
        uint256 amount = other.balanceOf(address(this));
        other.safeTransfer(to, amount);
        emit Rescued(address(other), to, amount);
    }
}
