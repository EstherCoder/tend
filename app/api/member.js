import * as chain from '../src/chain.js';
import { memberHandler } from './_logic.js';
export default function handler(req, res) { return memberHandler(req, res, { chain, env: process.env, fetchImpl: fetch }); }