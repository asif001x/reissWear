import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as methods from './paymentMethods.service.js';
import * as payments from './payments.service.js';

// HTTP only (CLAUDE.md rule 1). Customer handlers pass req.user so services filter by owner.

const noStore = (res) => res.set('Cache-Control', 'no-store');

/**
 * Screenshots (ADR-024): after the access check, a 302 to a 60-second presigned S3 URL. The
 * redirect itself is never cached or shared (`no-store`, no referrer), so the signed URL only
 * reaches the browser that asked; the existing `<img src>` / links keep working unchanged.
 */
function redirectToScreenshot(res, { url }) {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.redirect(302, url);
}

// ---- Customer --------------------------------------------------------------------------------

// A guest order's routes set `req.orderOwner` (its key was checked); otherwise the customer.
const ownerOf = (req) => req.orderOwner ?? payments.customerOwner(req.user);

export async function submitPayment(req, res) {
  const submission = await payments.submitPayment(
    ownerOf(req),
    req.params.orderNumber,
    req.body,
    req.file ?? null,
    requestContext(req),
  );
  noStore(res);
  sendSuccess(res, { submission }, { status: 201, message: 'Payment details submitted' });
}

export async function withdrawSubmission(req, res) {
  const submission = await payments.withdrawSubmission(
    ownerOf(req),
    req.params.orderNumber,
    req.params.submissionId,
    requestContext(req),
  );
  sendSuccess(res, { submission }, { message: 'Submission withdrawn' });
}

export async function customerScreenshot(req, res) {
  redirectToScreenshot(
    res,
    await payments.customerScreenshot(
      ownerOf(req),
      req.params.orderNumber,
      req.params.submissionId,
    ),
  );
}

// ---- Staff: submissions ----------------------------------------------------------------------

export async function listPayments(req, res) {
  const { payments: rows, meta } = await payments.listSubmissions(req.query);
  noStore(res);
  sendSuccess(res, rows, { meta });
}

export async function paymentStats(req, res) {
  noStore(res);
  sendSuccess(res, { stats: await payments.paymentStats() });
}

export async function getPayment(req, res) {
  noStore(res);
  sendSuccess(res, await payments.getSubmission(req.params.paymentId));
}

export async function adminScreenshot(req, res) {
  redirectToScreenshot(res, await payments.adminScreenshot(req.params.paymentId));
}

export async function startReview(req, res) {
  sendSuccess(
    res,
    await payments.startReview(req.user, req.params.paymentId, requestContext(req)),
    { message: 'Review started' },
  );
}

export async function approvePayment(req, res) {
  sendSuccess(
    res,
    await payments.approve(req.user, req.params.paymentId, req.body, requestContext(req)),
    { message: 'Payment verified' },
  );
}

export async function rejectPayment(req, res) {
  sendSuccess(
    res,
    await payments.reject(req.user, req.params.paymentId, req.body, requestContext(req)),
    { message: 'Payment rejected' },
  );
}

// ---- Staff: payment methods ------------------------------------------------------------------

export async function listMethods(req, res) {
  sendSuccess(res, { methods: await methods.listMethods() });
}

export async function getMethod(req, res) {
  sendSuccess(res, { method: await methods.getMethod(req.params.methodId) });
}

export async function createMethod(req, res) {
  const method = await methods.createMethod(req.user, req.body, requestContext(req));
  sendSuccess(res, { method }, { status: 201, message: 'Payment method created' });
}

export async function updateMethod(req, res) {
  const method = await methods.updateMethod(
    req.user,
    req.params.methodId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { method }, { message: 'Payment method updated' });
}

export async function deleteMethod(req, res) {
  await methods.deleteMethod(req.user, req.params.methodId, requestContext(req));
  res.status(204).end();
}

export async function reorderMethods(req, res) {
  const list = await methods.reorderMethods(req.user, req.body, requestContext(req));
  sendSuccess(res, { methods: list }, { message: 'Order saved' });
}
