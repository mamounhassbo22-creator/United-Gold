/* ibok-calc.js — معادلات قائمة ibok (الخادم والمتصفح بنفس النتيجة) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IbokCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STAMP_FEE = 1701;   // دمغة ثابتة على كل معاملة
  const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? 0 : Number(v));
  function compute(state) {
    const money = n(state.money_dropped);
    const done = (state.transfers || []).filter((t) => n(t.amount) > 0);   // المعاملة = تحويل بمبلغ أكبر من صفر
    const transfersTotal = done.reduce((a, t) => a + n(t.amount), 0);
    return { money, transfersTotal, count: done.length, stampsTotal: done.length * STAMP_FEE, remaining: money - transfersTotal };
  }
  return { STAMP_FEE, compute };
});
