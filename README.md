# Qarz Daftari

Qarzlar va qarzdorliklarni kuzatib borish uchun mobilga moslashgan veb-ilova. Kimga qancha pul berganingiz, kimdan qancha olganingiz, muddatlar va oylik statistikani bitta ilovada saqlaydi.

## Xususiyatlari

- 🔐 4 xonali PIN kod bilan himoyalash (ixtiyoriy)
- 💰 "Menga qarz" / "Men qarzman" bo'yicha alohida hisob
- 📅 Sana va muddat tanlash uchun o'rnatilgan kalendar
- 🔍 Qidiruv va filtrlar (faol / yopilgan / muddati o'tgan)
- 📊 Oylik hisobot va doiraviy diagramma (analitika)
- 🖼️ Fon rasmini o'zingiz tanlash imkoniyati
- 📱 To'liq offline ishlaydi, internet talab qilmaydi

## Fayl tuzilishi

```
├── index.html   → sahifa skeleti (head, meta teglar, #app konteyner)
├── style.css    → barcha vizual uslublar
├── script.js    → ilova mantig'i (holat, render, saqlash)
└── README.md    → shu fayl
```

Original fayl bitta katta `.html` fayl edi — GitHub'ga qulay joylashtirish uchun uchta alohida faylga (HTML/CSS/JS) ajratildi, mazmuniga hech qanday o'zgartirish kiritilmadi.

## Muhim: saqlash haqida

Ilova dastlab `window.storage` deb nomlangan maxsus API'ga yozilgan edi (Claude ilovasi ichidagi muhitga xos). Bu API oddiy brauzerlarda yoki GitHub Pages'da mavjud emas, shuning uchun `script.js` boshiga **localStorage asosidagi polifill** qo'shildi — ilova endi har qanday brauzerda to'liq ishlaydi, ma'lumotlar shu brauzer/qurilmada saqlanadi.

Bundan kelib chiqadigan cheklovlar:
- Ma'lumotlar faqat **shu brauzerda** saqlanadi — boshqa qurilma yoki brauzerda ochsangiz, bo'sh holatda boshlanadi (qayta PIN o'rnatish so'raladi).
- Brauzer keshi/ma'lumotlarini tozalasangiz, barcha qarzlar o'chib ketadi. Muhim ma'lumotlar uchun vaqti-vaqti bilan zaxira nusxa olishni tavsiya qilamiz.
- PIN kod faqat ekranni yopib turadi (interfeys darajasida) — u ma'lumotlarni shifrlamaydi. localStorage'dagi ma'lumotlarga brauzer dev-tools orqali PIN'siz ham kirish mumkin. Bu chinakam maxfiylik uchun emas, balki tasodifiy ko'rib qo'yishning oldini olish uchun himoya.

## Lokal ishga tushirish

Faylni shunchaki brauzerda ochish kifoya:

```bash
open index.html      # macOS
# yoki
start index.html      # Windows
```

Yoki lokal server orqali (ba'zi brauzer xususiyatlari — masalan, fon rasmi yuklash — `file://` da cheklangan bo'lishi mumkin):

```bash
python3 -m http.server 8000
# so'ng brauzerda: http://localhost:8000
```

## GitHub Pages'ga joylashtirish

1. GitHub'da yangi repository yarating (masalan, `qarz-daftari`).
2. Shu uchta faylni (`index.html`, `style.css`, `script.js`) repo'ning asosiy (root) papkasiga yuklang.
3. Repo **Settings → Pages** bo'limiga o'ting.
4. **Source** qismida `Deploy from a branch` ni tanlang, branch — `main`, papka — `/ (root)`.
5. Saqlagandan so'ng, bir necha daqiqada ilova quyidagi manzilda ochiladi:
   `https://<username>.github.io/<repo-nomi>/`

## Litsenziya

Shaxsiy foydalanish uchun — istalganicha o'zgartiring va moslashtiring.
