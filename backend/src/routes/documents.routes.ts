import { Router } from "express";
import multer from "multer";
import { env } from "../config/env";
import {
  deleteDocument,
  listDocuments,
  retryDocument,
  uploadDocument,
} from "../controllers/documents.controller";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_FILE_SIZE_BYTES,
    files: 1,
  },
});

const router = Router();

router.post("/", upload.single("file"), uploadDocument);
router.get("/", listDocuments);
router.post("/:id/retry", retryDocument);
router.delete("/:id", deleteDocument);

export default router;
