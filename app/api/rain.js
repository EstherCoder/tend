import * as chain from '../src/chain.js';
import { rainHandler } from './_logic.js';
export const config = { maxDuration: 30 };
export default function handler(req, res) { return rainHandler(req, res, { chain, env: process.env }); }