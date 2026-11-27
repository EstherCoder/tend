import { voiceHandler } from './_logic.js';
export default function handler(req, res) { return voiceHandler(req, res, { env: process.env, fetchImpl: fetch }); }