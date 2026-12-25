#!/bin/bash
# ينشئ قاعدة صغيرة جديدة من المخطط. لا يمس «sim» أبدًا.
if [ -z "$SIMDB" ] || [ "$SIMDB" = "sim" ] || [ "$SIMDB" = "rst" ]; then echo "set SIMDB=<yourname> (not sim/rst)"; exit 1; fi
su postgres -c "psql -p 55433 -q -c 'drop database if exists $SIMDB' -c 'create database $SIMDB template rst'" && su postgres -c "psql -p 55433 -d $SIMDB -q -f /home/claude/sim/setup.sql" >/dev/null
