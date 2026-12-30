/* bankak-calc.js — معادلات قائمة بنكك (تُستخدم في الخادم والمتصفح بنفس النتيجة) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BankakCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const CEILING = 15000000;        // كل سقف = 15 مليون
  const STAMP_STEP = 5000000;      // كل 5 ملايين (أو جزء منها) = دمغة واحدة
  const STAMP_FEE = 110;           // جنيه لكل عملية
  const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? 0 : Number(v));
  const stampUnits = (amount) => (n(amount) > 0 ? Math.ceil(n(amount) / STAMP_STEP - 1e-9) : 0);   // عدد الدمغات = تقريب لأعلى (المبلغ ÷ 5,000,000)
  const stampOf = (amount) => stampUnits(amount) * STAMP_FEE;

  function compute(state) {
    const money = n(state.money_dropped);
    const transfers = (state.transfers || []);
    const transfersTotal = transfers.reduce((a, t) => a + n(t.amount), 0);
    // الدمغات تُحسب على كل مبلغ مدخل في جداول العملاء: كل 5 ملايين أو جزء منها = معاملة واحدة × 110
    const stampsCount = (state.customers || []).reduce((a, c) => a + (c.rows || []).reduce((s2, r) => s2 + stampUnits(r.amount), 0), 0);
    const stampsTotal = stampsCount * STAMP_FEE;
    const customersTotal = (state.customers || []).reduce((a, c) => a + (c.rows || []).reduce((s, r) => s + n(r.amount), 0), 0);
    const remaining = money - transfersTotal;            // باقي القروش بعد التحويلات
    const available = remaining - customersTotal;         // المتاح النهائي للتحويل بعد خصم العملاء
    const ceilings = available > 0 ? Math.floor((available + 1e-6) / CEILING) : 0;
    return { money, transfersTotal, stampsCount, stampsTotal, remaining, customersTotal, available, ceilings };
  }
  return { CEILING, STAMP_STEP, STAMP_FEE, stampUnits, stampOf, compute };
});
