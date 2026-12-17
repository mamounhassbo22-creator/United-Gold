/*
 * calc.js — كل معادلات ملف Excel (uni.xlsx) في مكان واحد.
 * يُستخدم في الخادم (للتحقق والتصدير) وفي المتصفح (للحساب الفوري)، فلا يوجد اختلاف بين الاثنين.
 *
 * مصدر كل معادلة (ورقة!خلية في Excel) مكتوب بجانبها.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DIVISOR = 875; // العيار المرجعي في Excel

  const num = (v) => {
    if (v === null || v === undefined || v === '') return 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const isSet = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const fin = (v) => (Number.isFinite(v) ? v : null); // يعادل IFERROR(...,"")

  // استلام!E3:  =(B3+C3)*D3/875
  function itemNet(weight, sampleWeight, caliber) {
    return ((num(weight) + num(sampleWeight)) * num(caliber)) / DIVISOR;
  }

  // استلام!D9 (مجموع الصافي) + الخزنة!Y3 (=SUM(B:C): الوزن القائم)
  function sampleTotals(items) {
    let weight = 0, sampleWeight = 0, net = 0;
    for (const it of items || []) {
      weight += num(it.weight);
      sampleWeight += num(it.sample_weight);
      net += itemNet(it.weight, it.sample_weight, it.caliber);
    }
    return { weight, sample_weight: sampleWeight, gross: weight + sampleWeight, net };
  }

  // الموردين!D5: =IFERROR(B5/C5,0)   |   الموردين!F5: =D5-E5
  function supplierRow(check, price, received) {
    const required = fin(num(check) / num(price)) ?? 0;
    return { required, remaining: required - num(received) };
  }

  // الموردين!E15: =SUM(F5:F14)  (جملة المطلوب = مجموع "له")
  // ملاحظة: في Excel المورد 3 كان E45 =SUM(F38:F44) (يتجاهل 3 صفوف) — صُحّح هنا.
  function supplierTotal(rows) {
    let required = 0, remaining = 0;
    for (const r of rows || []) {
      const c = supplierRow(r.check_amount, r.price, r.received);
      required += c.required;
      remaining += c.remaining;
    }
    return { required, remaining };
  }

  // الموردين!J311 =IFERROR(H311/I311,"")        بضاعة
  // الموردين!I316 =IFERROR(J311 - Σ جملة كل مورد,"")   متبقي خزنة
  function suppliersBottom(moneyDropped, price, totalOwed) {
    const goods = fin(num(moneyDropped) / num(price));
    const remainingTreasury = goods === null ? null : goods - totalOwed;
    return { goods, remainingTreasury };
  }

  /*
   * الخزنة — تفاصيل الحريق
   *  C3  = الوزن القائم الإجمالي      C6 = الصافي الإجمالي
   *  E36 = وزن بعد الحريق (إدخال)     F36 = العيار بعد الحريق (إدخال)
   *  G36 =IFERROR(E36*F36,"")/875               صافي بعد الحريق
   *  H36 =IF(OR(E36<=0,F36<=0)," ",G36-C6)       الزيادة
   *  C46 =IF(OR(E36<=0,C3<=0)," ",C3-E36)        فرقة النار
   *  I46 =IFERROR(C6*875/C3,"")                  العيار المتوقع
   *  F41 =IFERROR(F36-I46," ")                   الزيادة في الأسهم
   */
  function burn(grossTotal, netTotal, burnWeight, burnCaliber) {
    const E = num(burnWeight), F = num(burnCaliber);
    const expectedCaliber = fin((netTotal * DIVISOR) / grossTotal);
    const burnNet = fin((E * F) / DIVISOR);
    const hasInputs = !(E <= 0 || F <= 0);
    return {
      burn_net: burnNet,
      surplus: hasInputs ? fin(burnNet - netTotal) : null,
      fire_loss: !(E <= 0 || grossTotal <= 0) ? grossTotal - E : null,
      expected_caliber: expectedCaliber,
      shares_surplus: hasInputs && expectedCaliber !== null ? F - expectedCaliber : null,
      has_inputs: hasInputs,
    };
  }

  /*
   * حسابات
   *  D6 قروش نزلت (إدخال)  D12 منصرفات (إدخال)  J6 السعر (إدخال)
   *  D17 =IFERROR(D6-D12,"")              الباقي
   *  J12 =IFERROR(D17/J6,"")              المطلوب
   *  J17 =الخزنة!C6                        الخزنة
   *  O6  =الخزنة!H36                       الزيادة بالجرام
   *  O12 =IFERROR(J6*O6," ")               صافي الربح
   *  O18 =IFERROR(J17-J12," ")             باقي المطلوب
   *  D21 =IFERROR(D12/J6,"")               المنصرف بالجرامات
   */
  function accounts(inp, treasuryNet, surplusGrams) {
    const D6 = num(inp.money_dropped), D12 = num(inp.expenses), J6 = num(inp.price);
    const rest = D6 - D12;
    const required = fin(rest / J6);
    const surplus = surplusGrams === null || surplusGrams === undefined ? null : surplusGrams;
    return {
      rest,
      required,
      treasury: treasuryNet,
      surplus_grams: surplus,
      net_profit: surplus === null ? null : fin(J6 * surplus),
      remaining_required: required === null ? null : fin(treasuryNet - required),
      spent_grams: fin(D12 / J6),
    };
  }

  return { DIVISOR, num, isSet, itemNet, sampleTotals, supplierRow, supplierTotal, suppliersBottom, burn, accounts };
});
