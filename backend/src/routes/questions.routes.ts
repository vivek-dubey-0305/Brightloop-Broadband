import { Router } from "express";
import { askQuestion } from "../controllers/questions.controller";

const router = Router();

router.post("/", askQuestion);

export default router;
