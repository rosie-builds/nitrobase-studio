# Nitro Base

واجهة **Supabase Studio** الأصلية، بنفس الشاشات ونفس التفاصيل، بالاسم والهوية بتوعك.
اللي تحت هو Supabase زي ما هو: نفس قاعدة البيانات، نفس الـauth، نفس الـstorage، نفس الـAPI.

> مبني على Supabase Studio — Apache License 2.0. تفاصيل التعديلات في [NOTICE](./NOTICE).
> Nitro Base مستقل وغير مرتبط بـSupabase أو معتمد منها.

## إيه اللي اتغير بالظبط

| الحاجة | قبل | بعد |
| --- | --- | --- |
| اسم التطبيق وtitle التاب | Supabase | Nitro Base |
| اللوجو + الفافيكون + صورة المشاركة | شعار Supabase | شعار Nitro Base |
| اسم التطبيق في الـweb manifest (لو ثبّته كتطبيق) | Supabase Studio | Nitro Base |
| قائمة المستخدم | — | سطر "Built on Supabase Studio" |

مفيش أي تغيير في الوظائف ولا في الـAPI ولا في قاعدة البيانات.
الاسم في الكود كله مركزي في ملف واحد: `apps/studio/lib/nitrobase-brand.ts`.

## البناء (مرة واحدة، على GitHub)

الريبو فيه `.github/workflows/nitrobase-studio.yml`:

- على كل push على `main`، وعلى أي tag شكله `v*`، بيبني صورة Docker للواجهة ويرفعها على
  `ghcr.io/<owner>/nitrobase-studio`.
- بياخد ١٥–٢٥ دقيقة أول مرة، وبعدها أسرع بفضل الـcache.

بعد أول build:

1. افتح **Packages** في الريبو → `nitrobase-studio` → **Package settings** → **Change visibility** → **Public**.
   (أو سيبها private واعمل `docker login ghcr.io` على السيرفر.)

## التشغيل على السيرفر

محتاج سيرفر ٢ vCPU و٤ جيجا رام على الأقل، وعليه Docker + Docker Compose.

```sh
git clone https://github.com/<owner>/<repo>.git nitrobase
cd nitrobase/docker
sh deploy-nitrobase.sh --url https://console.your-domain.com
```

السكربت بيعمل: ينسخ `.env.example` لـ`.env`، يولد كل الباسوردات والمفاتيح، ينزّل الصور،
يشغّل الستاك، ويطبع اللينك وبيانات الدخول.

بدون `--url` هيشتغل على `http://localhost:8000`.

الأمر اليدوي لو حبيت:

```sh
docker compose -f docker-compose.yml -f docker-compose.nitrobase.yml up -d
```

## التحديث من Supabase

```sh
cd docker && sh update.sh          # تحديث صور الخدمات
```

وللحصول على تحديثات واجهة Studio نفسها: `git pull` من upstream ثم إعادة تطبيق
الباتش `nitrobase-branding.patch` (الملف في مجلد الـkit) وحل أي تعارض. الباتش صغير
ومقصود إنه يفضل صغير.

## الترخيص

Apache 2.0. النصوص الأصلية وحقوق Supabase محفوظة زي ما هي، والملفات المعدّلة عليها
سطر بيقول إنها اتعدلت. الاسم واللوجو بتوع Supabase مش مستخدمين كبراند هنا.
