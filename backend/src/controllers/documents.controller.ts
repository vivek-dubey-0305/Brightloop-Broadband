import { NextFunction, Request, Response } from "express";
import {
  deleteDocumentById,
  HttpError,
  ingestUploadedDocument,
  listAllDocuments,
  retryFailedDocument,
} from "../services/document.service";

export async function uploadDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.file) {
      throw new HttpError(400, 'Multipart file field "file" is required.');
    }

    const result = await ingestUploadedDocument(
      req.file.originalname,
      req.file.buffer
    );

    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
}

export async function listDocuments(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const documents = await listAllDocuments();
    res.status(200).json({ documents });
  } catch (err) {
    next(err);
  }
}

export async function retryDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const result = await retryFailedDocument(id);
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
}

export async function deleteDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    await deleteDocumentById(id);
    res.status(200).json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
}
