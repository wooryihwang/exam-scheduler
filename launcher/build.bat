@echo off
chcp 65001 >nul
rem 고사시간표 시스템 exe 빌드 (Windows 내장 C# 컴파일러 사용, 설치 불필요)
cd /d "%~dp0"
rem 아이콘: Pillow 가 있으면 새로 그리고, 없으면 저장소의 app.ico 를 그대로 씀
python make_icon.py || (if exist app.ico (echo 아이콘을 새로 그리지 못해 기존 app.ico 를 씁니다) else (echo 아이콘 생성 실패 & exit /b 1))
python make_app_zip.py || (echo 앱 묶기 실패 & exit /b 1)
if not exist "..\실행파일" mkdir "..\실행파일"
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
"%CSC%" /nologo /codepage:65001 /target:winexe /optimize+ /win32icon:app.ico ^
  /resource:app.zip,app.zip ^
  /reference:System.Management.dll /reference:System.Windows.Forms.dll ^
  /reference:System.IO.Compression.dll /reference:System.Web.Extensions.dll ^
  /out:"..\실행파일\고사시간표시스템.exe" SmartScheduler.cs
if errorlevel 1 (echo 빌드 실패 & exit /b 1)
rem 프로그램 폴더 맨 위에 두는 바로 실행 파일 (같은 아이콘)
"%CSC%" /nologo /codepage:65001 /target:winexe /optimize+ /win32icon:app.ico ^
  /reference:System.Windows.Forms.dll /out:"..\고사시간표.exe" Starter.cs
if errorlevel 1 (echo 바로 실행 파일 빌드 실패 & exit /b 1)
rem 배포용 안내 파일 (사용법, 공개 소프트웨어 라이선스 고지)
copy /y "배포\*.txt" "..\실행파일\" >nul
echo 빌드 완료: ..\실행파일\고사시간표시스템.exe
