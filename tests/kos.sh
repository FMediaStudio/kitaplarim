# Tüm testler, birbirinden bağımsız parçalar halinde aynı anda: sh tests/kos.sh [derleme klasörü]
D=${1:-dist}; mkdir -p test-results; rm -f test-results/*.log
npx vitest run > test-results/birim.log 2>&1 &
i=0; for k in telefon bilgisayar; do i=$((i+1))
  PORT=$((4182+i)) DIST=$D npx playwright test --project=$k --grep-invert '(tarama|dogalses).spec' --workers=5 --output=test-results/$k > test-results/$k.log 2>&1 &
done; wait
# Yazı tanıma ve doğal sesler bütün çekirdekleri kullanır; ötekileri yavaşlatmasın diye sona kalır.
PORT=4185 DIST=$D npx playwright test tarama dogalses --workers=2 --output=test-results/tarama > test-results/tarama.log 2>&1
for k in birim telefon bilgisayar tarama; do echo "== $k"; grep -E "Tests |^ +x |passed|failed" test-results/$k.log | sort -u | cut -c1-140; done
