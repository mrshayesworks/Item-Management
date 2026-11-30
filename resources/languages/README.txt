=============================================================
 Item-Management - LANGUAGE FILES - how to change and translate
 (Справка по языковым файлам / Archivos de idioma / 语言文件说明)
=============================================================

This folder contains one text file per language:

    en.txt   English (the list of all texts of the program)
    ru.txt   Russian - Русский
    es.txt   Spanish - Español
    zh.txt   Chinese - 中文

Everything works without internet. The files are on this computer.


1. CHANGE THE LANGUAGE OF THE PROGRAM
-------------------------------------
Open the program, click "Settings & backup" (bottom left) and
click a language at the top of the page. The program changes
at once.

The chosen language is written in the file "config.txt" in the
folder above this one. It can also be changed there with Notepad:

    language = ru


2. CORRECT A TRANSLATION
------------------------
1. In Settings, click "Edit this language file".
   (Or open this folder and double-click the file, for example ru.txt.)
2. Every line looks like this:

       New sale = Новая продажа

   Left of the "=" sign: the English text. DO NOT CHANGE IT.
   Right of the "=" sign: the translation. Change only this part.

3. Keep words in {curly brackets} exactly as they are, for example
   {name} or {amount}. The program puts names and numbers there:

       Sales today: {count} · {amount} = Ventas de hoy: {count} · {amount}

4. Lines starting with # are notes. They are ignored.
5. Save the file (File > Save).
6. In the program, click "Reload language files" in Settings.
   (Or close and open the program again.)

A text that is not translated is shown in English.


3. ADD A NEW LANGUAGE
---------------------
Easy way: in Settings, click "Add a new language...", write a short
code (2 or 3 letters, for example uz or vi) and the name of the
language. A new file opens in Notepad with every English text and
an empty place after each "=" sign. Write the translations there.

By hand: copy en.txt, rename the copy with the language code
(for example uz.txt), change the lines at the top:

    @code = uz
    @name = O'zbekcha
    @englishName = Uzbek
    @locale = uz

and translate the text after each "=" sign.

The new language appears in Settings after "Reload language files".


4. SAVE AS UTF-8 (IMPORTANT FOR NON-LATIN LETTERS)
-------------------------------------------------
The files are saved as UTF-8 so every alphabet works. Notepad keeps
UTF-8 when you save an existing file. If you create a new file, choose
in Notepad: File > Save As > Encoding: UTF-8.

If something is wrong in a file (for example a missing "=" sign),
Settings shows the line number. The other lines still work.


5. AFTER AN UPDATE OF THE PROGRAM
---------------------------------
Your corrections are kept. At the first start after an update, the
program changes these files by itself:
  - lines you did not change get the new, better translation,
  - lines you changed stay as you wrote them,
  - new texts are added at the end of the file.
For a language you added yourself, Settings shows the button
"Add missing texts to the file".

The folder ".builtin" keeps the original files of the program, so
the program can see what you changed. Do not change it.

If a new version no longer includes a language, its file is removed
from this folder, unless you changed it.

To go back to the original translation of a language: close the
program, delete the file of that language (for example ru.txt) and
open the program again. A new copy is made.

This README file is replaced by each version of the program.
