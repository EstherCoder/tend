import * as chain from '../src/chain.js';
import { realRainHandler } from './_logic.js';
export const config = { maxDuration: 60 };
export default function handler(req, res) { return realRainHandler(req, res, { chain, env: process.env, fetchImpl: fetch }); }