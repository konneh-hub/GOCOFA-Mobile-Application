import { createHash } from 'node:crypto';
import { Router } from 'express';

import { config } from './config.js';
import { requireAuth } from './middleware/auth.js';

const router = Router();
const uploadFolder = 'gocofa/images';

router.use(requireAuth);

router.post('/signature', (_request, response) => {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  if (!cloudName || !apiKey || !apiSecret) {
    return response.status(503).json({
      error: 'Cloudinary image uploads are not configured on the server.',
    });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signatureBase = `folder=${uploadFolder}&timestamp=${timestamp}${apiSecret}`;
  const signature = createHash('sha1').update(signatureBase).digest('hex');

  return response.json({
    cloudName,
    apiKey,
    folder: uploadFolder,
    timestamp,
    signature,
  });
});

export default router;
