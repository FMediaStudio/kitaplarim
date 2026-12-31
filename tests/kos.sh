# Tüm testler, birbirinden bağımsız parçalar halinde aynı anda: sh tests/kos.sh [derleme klasörü]
D=${1:-dist}; mkdir -p test-results; rm -f test-results/*.log
npx vitest run > test-results/birim.log 2>&1 &
i=0; for k in telefon bilgisayar; do i=$((i+1))
  PORT=$((4182+i)) DIST=$D npx playwright test --project=$k --workers=5 --output=test-results/$k > test-results/$k.log 2>&1 &
done; wait
for k in birim telefon bilgisayar; do echo "== $k"; grep -E "Tests |^ +x |passed|failed" test-results/$k.log | sort -u | cut -c1-140; done
