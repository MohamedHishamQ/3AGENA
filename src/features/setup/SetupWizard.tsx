/**
 * Agina POS - Setup Wizard (First Launch)
 * 
 * Screen 1: Appears only on first run to configure the restaurant and create the owner account.
 */

import React, { useState } from 'react';
import { Numpad } from '@/components/Numpad';

interface SetupWizardProps {
  onComplete: () => void;
}

export function SetupWizard({ onComplete }: SetupWizardProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Restaurant details
  const [restaurantName, setRestaurantName] = useState('عجينة');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('شكراً لزيارتكم 🙏');

  // Step 2: Owner account & PIN
  const [ownerName, setOwnerName] = useState('المالك');
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinStep, setPinStep] = useState<'enter' | 'confirm'>('enter');

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantName.trim()) {
      setError('يرجى إدخال اسم المطعم');
      return;
    }
    setError(null);
    setStep(2);
  };

  const handleFinish = async () => {
    if (!ownerName.trim()) {
      setError('يرجى إدخال اسم المالك');
      return;
    }

    if (pin.length < 4 || pin.length > 6) {
      setError('يجب أن يتكون الرقم السري من 4 إلى 6 أرقام');
      return;
    }

    if (pin !== pinConfirm) {
      setError('الرقم السري غير متطابق، حاول مجدداً');
      setPinConfirm('');
      setPinStep('confirm');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (window.api) {
        // 1. Save restaurant settings
        await window.api.settings.set('restaurant_name', restaurantName.trim());
        await window.api.settings.set('restaurant_phone', phone.trim());
        await window.api.settings.set('restaurant_address', address.trim());
        await window.api.settings.set('tax_number', taxNumber.trim());
        await window.api.settings.set('receipt_footer', receiptFooter.trim());
        await window.api.settings.set('setup_complete', true);

        // 2. Create Owner user
        await window.api.users.setupOwner(ownerName.trim(), pin);
      }
      onComplete();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء حفظ البيانات');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF4D8] flex flex-col items-center justify-center p-6 text-[#71330F]" dir="rtl">
      {/* Brand Header */}
      <div className="flex flex-col items-center gap-3 mb-6">
        <div className="w-24 h-24 bg-[#FFC20E] rounded-2xl flex items-center justify-center shadow-md border-3 border-[#71330F] p-2">
          <span className="text-3xl font-extrabold text-[#B21F24] font-['Lalezar']">عجينة</span>
        </div>
        <h1 className="text-2xl font-bold text-[#B21F24] font-['Cairo']">
          معالج الإعداد الأولي للمطعم
        </h1>
        <p className="text-sm text-[#71330F]/70">
          {step === 1 ? 'الخطوة 1 من 2: بيانات المطعم والإيصال' : 'الخطوة 2 من 2: حساب المالك والرقم السري'}
        </p>
      </div>

      {/* Main Card */}
      <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-lg border-2 border-[#71330F]/20">
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-sm font-semibold flex items-center gap-2">
            <span>⚠️</span> {error}
          </div>
        )}

        {step === 1 ? (
          <form onSubmit={handleNextStep} className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-[#71330F] mb-1.5">
                اسم المطعم <span className="text-[#C62828]">*</span>
              </label>
              <input
                type="text"
                required
                value={restaurantName}
                onChange={(e) => setRestaurantName(e.target.value)}
                className="w-full h-12 px-4 rounded-xl border-2 border-[#71330F]/20 focus:border-[#FFC20E] outline-none text-base font-medium"
                placeholder="عجينة"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-bold text-[#71330F] mb-1.5">رقم الهاتف</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-12 px-4 rounded-xl border-2 border-[#71330F]/20 focus:border-[#FFC20E] outline-none text-base"
                  placeholder="01xxxxxxxxx"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-[#71330F] mb-1.5">الرقم الضريبي (إن وجد)</label>
                <input
                  type="text"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  className="w-full h-12 px-4 rounded-xl border-2 border-[#71330F]/20 focus:border-[#FFC20E] outline-none text-base"
                  placeholder="اختياري"
                  dir="ltr"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#71330F] mb-1.5">عنوان الفرع</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full h-12 px-4 rounded-xl border-2 border-[#71330F]/20 focus:border-[#FFC20E] outline-none text-base"
                placeholder="مثال: القاهرة، المعادي، شارع 9"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-[#71330F] mb-1.5">رسالة أسفل الإيصال</label>
              <input
                type="text"
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full h-12 px-4 rounded-xl border-2 border-[#71330F]/20 focus:border-[#FFC20E] outline-none text-base"
              />
            </div>

            <button
              type="submit"
              className="w-full h-14 mt-4 bg-[#FFC20E] hover:bg-[#FFC20E]/90 text-[#B21F24] font-extrabold text-lg rounded-xl shadow-md cursor-pointer transition-all active:scale-98"
            >
              متابعة إلى حساب المالك ←
            </button>
          </form>
        ) : (
          <div className="flex flex-col items-center">
            <div className="w-full mb-4">
              <label className="block text-sm font-bold text-[#71330F] mb-1.5">اسم المالك</label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full h-12 px-4 rounded-xl border-2 border-[#71330F]/20 focus:border-[#FFC20E] outline-none text-base font-bold text-[#B21F24]"
                placeholder="مثال: أحمد"
              />
            </div>

            <div className="mb-4 text-center">
              <span className="text-sm font-bold text-[#71330F]">
                {pinStep === 'enter' ? 'أدخل الرقم السري للمالك (4 إلى 6 أرقام):' : 'تأكيد الرقم السري:'}
              </span>
              <div className="flex justify-center gap-3 mt-3 h-10 items-center">
                {Array.from({ length: 6 }).map((_, i) => {
                  const currentStr = pinStep === 'enter' ? pin : pinConfirm;
                  const isFilled = i < currentStr.length;
                  return (
                    <div
                      key={i}
                      className={`w-4 h-4 rounded-full border-2 transition-all ${
                        isFilled ? 'bg-[#B21F24] border-[#B21F24] scale-110' : 'border-[#71330F]/30 bg-transparent'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {pinStep === 'enter' ? (
              <Numpad
                value={pin}
                onChange={setPin}
                onSubmit={() => {
                  if (pin.length >= 4) {
                    setError(null);
                    setPinStep('confirm');
                  } else {
                    setError('الرقم السري لا يقل عن 4 أرقام');
                  }
                }}
                submitLabel="التالي: تأكيد الرقم السري"
                submitDisabled={pin.length < 4}
              />
            ) : (
              <Numpad
                value={pinConfirm}
                onChange={setPinConfirm}
                onSubmit={handleFinish}
                submitLabel={loading ? 'جاري الحفظ...' : 'حفظ وبدء العمل'}
                submitDisabled={loading || pinConfirm.length < 4}
              />
            )}

            <button
              type="button"
              onClick={() => {
                if (pinStep === 'confirm') {
                  setPinStep('enter');
                  setPinConfirm('');
                } else {
                  setStep(1);
                }
              }}
              className="mt-4 text-sm font-bold text-[#71330F]/70 hover:text-[#71330F] underline cursor-pointer"
            >
              ← رجوع
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
