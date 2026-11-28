@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==========================================
echo   SmartQueue - מעלה שינויים לענן...
echo ==========================================
git add .
git commit -m "Update SmartQueue %date% %time%"
git push
echo.
echo ==========================================
echo   העלאה הסתיימה בהצלחה! האתר יתעדכן בעוד כדקה.
echo ==========================================
pause
