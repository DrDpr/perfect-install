@echo off
rem Build and install this checkout as it is: no pull, no switch to main. Needs pfi on PATH.
pfi --repo "%~dp0." --here %*
