import * as chain from '../src/chain.js';
import { faucetHandler } from './_logic.js';
export default function handler(req, res) { return faucetHandler(req, res, { chain, env: process.env }); }