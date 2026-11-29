# RoomCanvas AI - Deployment Script
# Run this to deploy all fixes and achieve zero console errors

Write-Host "`n=== RoomCanvas AI Deployment Script ===" -ForegroundColor Cyan
Write-Host "This will deploy all fixes to eliminate console errors`n" -ForegroundColor Cyan

# Step 1: Verify local backend works
Write-Host "[1/6] Verifying backend imports..." -ForegroundColor Yellow
cd backend
.\venv\Scripts\Activate.ps1
$backendTest = python -c "from app.main import app; print('OK')" 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "✗ Backend import failed!" -ForegroundColor Red
    Write-Host $backendTest
    exit 1
}
Write-Host "✓ Backend imports successfully" -ForegroundColor Green
cd ..

# Step 2: Check git status
Write-Host "`n[2/6] Checking git status..." -ForegroundColor Yellow
$gitStatus = git status --porcelain
if ($gitStatus) {
    Write-Host "✓ Found changes to commit:" -ForegroundColor Green
    git status --short
} else {
    Write-Host "✓ No changes to commit" -ForegroundColor Green
}

# Step 3: Review changes
Write-Host "`n[3/6] Files that will be deployed:" -ForegroundColor Yellow
Write-Host "Backend:" -ForegroundColor Cyan
Write-Host "  - app/main.py (CORS, startup, cache headers)" -ForegroundColor White
Write-Host "  - app/config.py (Redis naming, ALLOWED_ORIGIN_REGEX)" -ForegroundColor White
Write-Host "  - app/database/models.py (stage_detail, indexes)" -ForegroundColor White
Write-Host "  - app/cache/__init__.py (version-stamped cache)" -ForegroundColor White
Write-Host "  - app/schemas/generation.py (project_id, edit_report)" -ForegroundColor White
Write-Host "  - app/routers/history.py (bump_history_version)" -ForegroundColor White
Write-Host "  - migrations/versions/aec4cb24b52b_*.py (migration)" -ForegroundColor White
Write-Host "`nFrontend:" -ForegroundColor Cyan
Write-Host "  - src/api/client.ts (NaN guard)" -ForegroundColor White
Write-Host "  - src/api/types.ts (project_id, EditReport)" -ForegroundColor White
Write-Host "  - src/api/queries.ts (polling)" -ForegroundColor White
Write-Host "  - src/utils/ids.ts (toId helper)" -ForegroundColor White
Write-Host "  - src/pages/AnalysisPage.tsx (validation)" -ForegroundColor White
Write-Host "  - src/pages/ResultsPage.tsx (toId usage)" -ForegroundColor White
Write-Host "`nConfig:" -ForegroundColor Cyan
Write-Host "  - render.yaml (ALLOWED_ORIGIN_REGEX fix)" -ForegroundColor White

$confirm = Read-Host "`nProceed with deployment? (yes/no)"
if ($confirm -ne "yes") {
    Write-Host "Deployment cancelled" -ForegroundColor Yellow
    exit 0
}

# Step 4: Git add and commit
Write-Host "`n[4/6] Committing changes..." -ForegroundColor Yellow
git add backend/app/main.py
git add backend/app/config.py
git add backend/app/database/models.py
git add backend/app/cache/__init__.py
git add backend/app/schemas/generation.py
git add backend/app/routers/history.py
git add backend/app/database/session.py
git add backend/migrations/versions/aec4cb24b52b_add_stage_detail_and_indexes.py
git add frontend/src/api/client.ts
git add frontend/src/api/types.ts
git add frontend/src/api/queries.ts
git add frontend/src/utils/ids.ts
git add frontend/src/pages/AnalysisPage.tsx
git add frontend/src/pages/ResultsPage.tsx
git add render.yaml
git add FIXES_COMPLETED.md
git add IMPLEMENTATION_STATUS.md
git add DEPLOY_FIX_PLAN.md

$commitMsg = @"
fix: eliminate all console errors - CORS, NaN paths, polling, cache

Backend:
- Fix CORS with _origin_allowed() helper and proper regex
- Implement version-stamped history cache (bump_history_version)
- Remove per-generation cache (caused staleness)
- Fix startup: non-blocking, recover crashed jobs, 6min sweeper timeout
- Add Cache-Control: no-store headers
- Fix Redis naming consistency
- Add stage_detail column and performance indexes
- Migration with root_id backfill SQL

Frontend:
- Add NaN/undefined/null path guard in safeFetch
- Create toId() helper for safe ID parsing
- Update GenerationOut type with project_id, edit_report, etc
- Implement adaptive polling (1.5s → 3s → 6s)
- Fix retry logic to check ApiError.status
- Validate project_id before navigation
- Use toId() in ResultsPage route params

Config:
- Fix ALLOWED_ORIGIN_REGEX to be anchored and escaped

Expected result: ZERO console errors
"@

git commit -m $commitMsg

if ($LASTEXITCODE -ne 0) {
    Write-Host "✗ Commit failed!" -ForegroundColor Red
    exit 1
}
Write-Host "✓ Changes committed" -ForegroundColor Green

# Step 5: Push to origin
Write-Host "`n[5/6] Pushing to origin..." -ForegroundColor Yellow
git push origin main

if ($LASTEXITCODE -ne 0) {
    Write-Host "✗ Push failed!" -ForegroundColor Red
    exit 1
}
Write-Host "✓ Pushed to origin" -ForegroundColor Green

# Step 6: Post-deployment instructions
Write-Host "`n[6/6] Deployment initiated!" -ForegroundColor Green
Write-Host "`n=== Next Steps ===" -ForegroundColor Cyan
Write-Host "1. Watch Render deployment:" -ForegroundColor Yellow
Write-Host "   https://dashboard.render.com (check Events & Logs tabs)" -ForegroundColor White
Write-Host ""
Write-Host "2. Wait for Vercel deployment:" -ForegroundColor Yellow
Write-Host "   https://vercel.com (check Deployments)" -ForegroundColor White
Write-Host ""
Write-Host "3. Test backend health (after Render deploys):" -ForegroundColor Yellow
Write-Host "   curl https://roomcanvas.onrender.com/api/health" -ForegroundColor White
Write-Host ""
Write-Host "4. Test CORS:" -ForegroundColor Yellow
Write-Host "   curl -i -X OPTIONS 'https://roomcanvas.onrender.com/api/health' \" -ForegroundColor White
Write-Host "     -H 'Origin: https://roomcanvasai.vercel.app' \" -ForegroundColor White
Write-Host "     -H 'Access-Control-Request-Method: GET'" -ForegroundColor White
Write-Host ""
Write-Host "5. Open browser and check console:" -ForegroundColor Yellow
Write-Host "   https://roomcanvasai.vercel.app" -ForegroundColor White
Write-Host "   DevTools → Console → Should show ZERO errors" -ForegroundColor White
Write-Host ""
Write-Host "6. Test full workflow:" -ForegroundColor Yellow
Write-Host "   - Sign in" -ForegroundColor White
Write-Host "   - Upload image" -ForegroundColor White
Write-Host "   - Wait for generation" -ForegroundColor White
Write-Host "   - Check URL is /results/{number} (not /results/NaN)" -ForegroundColor White
Write-Host "   - Verify no CORS errors" -ForegroundColor White
Write-Host ""
Write-Host "If backend fails to start:" -ForegroundColor Red
Write-Host "  1. Check Render logs for the actual error" -ForegroundColor White
Write-Host "  2. May need to run migrations manually in Render Shell" -ForegroundColor White
Write-Host "  3. Check DATABASE_URL is set correctly" -ForegroundColor White
Write-Host "  4. Verify all required env vars are set (see DEPLOY_FIX_PLAN.md)" -ForegroundColor White
Write-Host ""
Write-Host "=== Deployment Complete ===" -ForegroundColor Green
Write-Host "Watch the deployments and test thoroughly!" -ForegroundColor Cyan
Write-Host ""
