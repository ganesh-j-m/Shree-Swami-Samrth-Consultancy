import express, { Router } from "express";
import { asyncHandler } from "../lib/http";
import { handleWebhook } from "../services/payments";

/** Razorpay webhook. Mounted BEFORE the JSON body parser: the HMAC signature is computed over the exact raw bytes. */
const router = Router();
router.post(
  "/razorpay",
  express.raw({ type: "*/*", limit: "1mb" }),
  asyncHandler(async (req, res) => {
    const result = await handleWebhook(req.body as Buffer, req.header("x-razorpay-signature"));
    res.json(result);
  })
);
export default router;
