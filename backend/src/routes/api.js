const express = require('express');
const authRoutes = require('./auth');
const attendanceRoutes = require('./attendance');
const productsRoutes = require('./products');
const categoriesRoutes = require('./categories');
const suppliersRoutes = require('./suppliers');
const customersRoutes = require('./customers');
const ordersRoutes = require('./orders');
const stockInRoutes = require('./stock-in');
const stockMovementsRoutes = require('./stock-movements');
const reportsRoutes = require('./reports');
const usersRoutes = require('./users');
const activityRoutes = require('./activity');
const customerPortalRoutes = require('./customer-portal');
const supportTicketRoutes = require('./support-tickets');
const { requireAuth } = require('../middleware/auth');
const { activityAudit } = require('../middleware/activity-audit');
const { HttpError } = require('./common');

const router = express.Router();

router.use(authRoutes);
router.use(requireAuth);
router.use(activityAudit);
router.use(attendanceRoutes);
router.use(customerPortalRoutes);
router.use(supportTicketRoutes);
router.use(productsRoutes);
router.use(categoriesRoutes);
router.use(suppliersRoutes);
router.use(customersRoutes);
router.use(ordersRoutes);
router.use(stockInRoutes);
router.use(stockMovementsRoutes);
router.use(reportsRoutes);
router.use(usersRoutes);
router.use(activityRoutes);

router.use((error, req, res, next) => {
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  return next(error);
});

module.exports = router;
