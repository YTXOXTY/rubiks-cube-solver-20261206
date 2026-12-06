[![Rubik's Cube Solver](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/YTXOXTY/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/YTXOXTY/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

# Rubik's Cube Solver

A Rubik's Cube solver that beats the house two-phase baseline: it runs a from-scratch Kociemba two-phase search as a portfolio over 3 whole-cube orientations × {cube, inverse cube} with 2,500,000 nodes per solve and keeps the shortest solution found. Every candidate is replayed on the original cube and only accepted if it solves it. Deterministic: fixed node budgets, never the wall clock.

Practice set (kit's own checker): 700,906 / 1,000,000 vs house baseline 585,405 — 191 moves total vs 217, all 10 instances solved in 8.8 s (limit 60 s).

Entry for the [Rubik's Cube solver bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) on make.fun.
