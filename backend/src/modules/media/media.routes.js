import { Router } from 'express';
import multer from 'multer';
import { authenticate, requireRole, ROLES } from '../../middleware/auth.js';
import { validate, idParams } from '../../middleware/validate.js';
import { created } from '../../lib/http.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

const router = Router();

const MAX_BYTES = 2 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });

// The type is decided from the file's leading bytes, never from the
// client-supplied name or Content-Type. SVG is deliberately not accepted.
function sniffImageType(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

router.post('/', authenticate, requireRole(ROLES.ADMIN), upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose an image file to upload.');
  const mimeType = sniffImageType(req.file.buffer);
  if (!mimeType) throw badRequest('Only PNG, JPEG or WebP images are allowed.', undefined, 'UNSUPPORTED_FILE');

  const file = await prisma.mediaFile.create({
    data: {
      filename: req.file.originalname.replace(/[^\w.\- ]/g, '_').slice(0, 120),
      mimeType,
      size: req.file.size,
      data: req.file.buffer,
      uploadedById: req.user.id,
    },
    select: { id: true, filename: true, mimeType: true, size: true },
  });
  created(res, { ...file, url: `/api/media/${file.id}` });
});

// Public: images are shown on the public booking pages.
router.get('/:id', validate({ params: idParams }), async (req, res) => {
  const file = await prisma.mediaFile.findUnique({ where: { id: req.valid.params.id } });
  if (!file) throw notFound('Image');
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', file.size);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.end(Buffer.from(file.data));
});

export default router;
