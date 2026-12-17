import { Router } from 'express';

const router = Router();

router.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'API Soluções Financeiras',
  });
});

export default router;
