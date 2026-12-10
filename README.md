# UzDevSpace — Vercel + TiDB Cloud

## Fayl tuzilishi

```text
uzdevspace-vercel/
├── index.html
├── package.json
├── .env.example
├── .gitignore
├── README.md
└── api/
    └── notes.js
```

## 1. TiDB Cloud sozlamalari

TiDB Cloud klasteringizdagi connection ma’lumotlarini oling. Vercel’da quyidagi Environment Variables qiymatlarini kiriting. `DB_HOST` maydoniga faqat hostname kiriting (masalan, `gateway....tidbcloud.com`); kod `https://` prefiksini ham olib tashlaydi, lekin eng to‘g‘ri qiymat — TiDB bergan asl hostname.

- `DB_HOST` — TiDB host manzili.
- `DB_PORT` — TiDB porti, odatda `4000`.
- `DB_USER` — database foydalanuvchisi.
- `DB_PASS` — database paroli.
- `DB_NAME` — database nomi, masalan `test`.
- `ADMIN_TOKEN` — loyihalarni o‘chirish uchun uzun va maxfiy admin kaliti.
- `LIKE_SECRET` — ixtiyoriy, lekin tavsiya etiladigan alohida maxfiy kalit.

`ADMIN_TOKEN` va `LIKE_SECRET` qiymatlarini HTML/JavaScript ichiga yozmang. Ularni GitHub’ga ham joylamang. `LIKE_SECRET` qiymatini keyinchalik o‘zgartirsangiz, brauzerlar uchun oldingi layk identifikatorlari yangidan hisoblanadi.

## 2. Vercel’ga joylash

1. Ushbu papkani GitHub repository’ga yuklang.
2. Vercel’da **Add New → Project** orqali repository’ni import qiling.
3. Framework Preset sifatida **Other** tanlansa bo‘ladi. Build command talab qilinmaydi.
4. Project Settings → Environment Variables bo‘limida yuqoridagi qiymatlarni kiriting.
5. Deploy qiling.

`api/notes.js` fayli Vercel’da avtomatik ravishda `/api/notes` endpointi bo‘ladi.

## 3. Mahalliy sinov

Node.js 20 yoki undan yuqori versiya kerak:

```bash
npm install
npx vercel dev
```

`npx vercel dev` ishlashi uchun Vercel CLI kerak bo‘lishi mumkin. Mahalliy `.env.local` faylini yarating va `.env.example` dagi qiymatlarni haqiqiy ma’lumotlar bilan to‘ldiring.

## 4. Xususiyatlar va xavfsizlik

- Loyihalar TiDB Cloud MySQL bazasida saqlanadi.
- Qidiruv, kategoriya filtri va 30 tadan sahifalab yuklash mavjud.
- Bir brauzer bir loyihaga bir marta layk bosishi mumkin. Bu akkaunt darajasidagi identifikatsiya emas; cookie o‘chirilsa yoki boshqa brauzer ishlatilsa, yana layk berish mumkin.
- Bir brauzerdan loyiha yuborish orasida 15 soniyalik cheklov bor.
- O‘chirish faqat `ADMIN_TOKEN` to‘g‘ri bo‘lsa bajariladi. Saytda 🗑️ tugmasi bosilganda kalit so‘raladi.
- Eski `projects` jadvali mavjud bo‘lsa, uning yozuvlari saqlanadi. `project_likes` va `project_post_limits` jadvallari avtomatik yaratiladi.

## 5. Muhim xavfsizlik eslatmasi

- `DB_PASS`, `ADMIN_TOKEN` va `LIKE_SECRET` qiymatlarini HTML, JavaScript yoki GitHub kodiga yozmang.
- Agar database paroli chatga, kodga yoki GitHub repository'ga chiqib ketgan bo‘lsa, TiDB Cloud’da parolni darhol almashtiring va Vercel Environment Variables'da yangilang.
- `.gitignore` `.env` va `.env.local` fayllarini GitHub'ga yuborilishidan saqlaydi. `.env.example` esa faqat namuna qiymatlarini saqlaydi.

## 6. Tekshiruv

```bash
npm install
node --check api/notes.js
```

Node.js sintaksis tekshiruvi bazaga ulanishni anglatmaydi. TiDB Cloud’ga haqiqiy ulanish faqat Vercel Environment Variables, klaster holati va tarmoq ruxsatlari bilan tekshiriladi.
