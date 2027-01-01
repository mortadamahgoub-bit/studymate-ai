STUDY MATE AI  -  your IGCSE and A Level tutor (Cambridge + Edexcel)
=====================================================================

HOW TO START
1. Double-click START.bat
   - First time only: it installs Node.js if needed (click Yes if Windows asks),
     then sets itself up (about a minute).
2. Your browser opens at http://localhost:5173
3. First time only: click Settings and paste your API key. Either:
   - an OpenRouter key (starts sk-or-), which can use free models.
     Get one at https://openrouter.ai/keys
   - or an Anthropic key (starts sk-ant-) from https://console.anthropic.com
   The key is saved only in this folder, in config.json. Don't share that file.
4. Keep the black window open while you study. Close it to stop.

GET THE OFFICIAL PAST PAPERS (do this once)
Library tab > Get official papers. Tick your subjects and years, then Start.
It downloads the free official question papers, mark schemes, examiner reports,
grade boundaries and syllabuses from Pearson Edexcel and Cambridge into the
Library folder. The tutor then reads them when it answers, quizzes and marks.
- Edexcel: 2019 onwards. The newest series may be locked by Pearson until
  later; those are skipped and counted as "locked".
- Cambridge only publishes its latest series, specimens and syllabuses for free.
  Older Cambridge papers need your school's School Support Hub login: download
  them there and drop the PDFs into the Library folder.
- Textbooks: drop in PDFs of books you own. They are searched too.

WHAT IT DOES
Learn
- Ask            : chat with a tutor that follows your syllabus. Photos, PDFs
                   (even scanned ones) and voice. Draws graphs and diagrams.
                   Modes: explain fully, step-by-step hints, or explain it back.
- AI chat        : a general AI for anything, not tied to your subjects. Pick
                   from many models. The owner chooses if students see it.
- Revision notes : ready-made notes for every topic in 20 subjects. No AI used.
                   Written by AI and not checked by a teacher.
- Lessons        : listen to a topic, or watch it as slides with a voice.
- Notes maker    : one-page notes from a topic, a PDF or your class notes.
- Formula sheets, Command words, Practical skills, Essay coach, Coding.
Practise
- Quiz me        : exam-style questions, marked for you. Send a quiz to a friend.
- Mock exam      : real papers with the official time limit and a grade estimate.
- By topic       : every past-paper question on a topic, from all the open papers, as printed.
- My level       : practice gets harder or easier as you answer.
- Write by hand  : answer on the screen with a pen or finger.
- Mark my work   : photo or typed answer, marked line by line, with a model answer.
- Mistakes       : every wrong answer saved, to retry until it's fixed.
- Flashcards     : spaced repetition.
Plan
- Topic patterns : which topics come up most in your past papers.
- Exam night     : a short review sheet for the night before.
- Plan & countdown, Progress (predicted grade, points, badges, weekly report).
- Continue       : one button on the Dashboard that carries on where you stopped,
                   next to your estimated grade (from the boards' own June 2026
                   boundaries) and your streak.
- Streak         : 5 questions make a day count, and one day off a week is fine.
                   7 days: a badge. 30 days: a free week. 60 days: a free month.
                   The owner adds the free days on the Users page.
- Study reminders: a daily reminder on your phone, at the time you choose.
                   Needs the online app. On iPhone, add it to the Home Screen first.
- Focus timer    : the Focus button at the top (25-minute sessions).

STUDENTS
Each student gets their own progress, plan, flashcards and chats. Pick the
student at the top; add students in Settings.
Each student chooses whether chats and notes stay on their own device or are
also saved to their account, so they are there on a new phone or browser.

DOUBLE-CHECK MODE (Settings)
A second AI checks marks and maths answers and warns you when they disagree.
It uses extra requests, so leave it off if you hit the free daily limit.

USE IT ON YOUR PHONE (Settings)
Turn on phone access in Settings. Your phone must be on the same Wi-Fi.
Open the address shown in Settings and sign in. If Windows asks, allow
Node.js on private networks. Your API key can only be changed on the PC.

UPDATES (Settings > Check for updates)
The app downloads new versions itself. Your key, progress and Library are
never touched by an update.

Your progress is saved in the data folder here. Back it up if you move the app.

COST AND MODELS
OpenRouter free models cost nothing but have limits (about 20 questions a
minute and a daily cap) and are less accurate than paid models. If one is busy
the app tries another free model automatically. Photos go to a free model that
can read images. Adding $10 of credit on OpenRouter raises the daily cap.
With an Anthropic key: Opus is the smartest, Sonnet cheaper, Haiku cheapest.
Change the model in Settings.

ACCOUNTS AND SIGNING IN
Everyone signs in with their own username and password. The first time you
open the app after this update, create your account and pick "Yes, keep ...'s
progress" so your old progress, chats and points move into it.
Passwords are stored only as scrambled hashes, never as plain text.
Forgot a password? Sign in on the PC as anyone, open Settings and use
"Reset a student's password". Other phones and computers need the invite code
you set in Settings to make a new account.

ONLINE VERSION (no PC needed)
The same app can run on Render (free) with a Neon database (free). Your OpenRouter
key, database address and invite code go into Render's Environment settings,
never into GitHub. Online, each student gets DAILY_LIMIT AI requests a day,
the account named in ADMIN_USER can reset passwords, and the past-papers
Library is not available (the free host can't store the PDFs).
Paid backup AI: when the usual AI is slow or busy, Claude Haiku 5.5 answers
instead, using your OpenRouter credit. The owner sees today's spending on the
Users page, and can change the daily limit ($0.50) or turn it off there.
