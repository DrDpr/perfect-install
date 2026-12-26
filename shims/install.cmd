@echo off
rem Opens a menu: get the latest version, or install this folder as it is. Needs pfi on PATH.
pfi --repo "%~dp0." %*
