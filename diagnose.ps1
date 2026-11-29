# RoomCanvas AI - Post-Deployment Diagnostic Script
# Run this after deployment to check if all fixes are working

Write-Host "`n=== RoomCanvas AI Diagnostic Tool ===" -ForegroundColor Cyan
Write-Host "Checking deployment health...`n" -ForegroundColor Cyan

$backendUrl = "https://roomcanvas.onrender.com"
$frontendUrl = "https://roomcanvasai.vercel.app"

# Test 1: Backend Health
Write-Host "[1/7] Testing backend health endpoint..." -ForegroundColor Yellow
try {
    $health = Invoke-RestMethod -Uri "$backendUrl/api/health" -Method Get -TimeoutSec 10
    Write-Host "✓ Backend is responding" -ForegroundColor Green
    Write-Host "  Status: $($health.status)" -ForegroundColor White
} catch {
    Write-Host "✗ Backend health check failed!" -ForegroundColor Red
    Write-Host "  Error: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "  → Backend may be sleeping, crashed, or not deployed yet" -ForegroundColor Yellow
}

# Test 2: CORS Preflight
Write-Host "`n[2/7] Testing CORS preflight..." -ForegroundColor Yellow
try {
    $response = Invoke-WebRequest -Uri "$backendUrl/api/health" `
        -Method Options `
        -Headers @{
            "Origin" = $frontendUrl
            "Access-Control-Request-Method" = "GET"
            "Access-Control-Request-Headers" = "authorization"
        } `
        -TimeoutSec 10
    
    $corsHeader = $response.Headers["Access-Control-Allow-Origin"]
    if ($corsHeader) {
        Write-Host "✓ CORS headers present" -ForegroundColor Green
        Write-Host "  Access-Control-Allow-Origin: $corsHeader" -ForegroundColor White
    } else {
        Write-Host "✗ No CORS headers in response!" -ForegroundColor Red
        Write-Host "  → Check ALLOWED_ORIGINS environment variable" -ForegroundColor Yellow
    }
} catch {
    Write-Host "✗ CORS preflight failed!" -ForegroundColor Red
    Write-Host "  Error: $($_.Exception.Message)" -ForegroundColor Red
}

# Test 3: Config Endpoint
Write-Host "`n[3/7] Testing config endpoint..." -ForegroundColor Yellow
try {
    $config = Invoke-RestMethod -Uri "$backendUrl/api/config" -Method Get -TimeoutSec 10
    Write-Host "✓ Config endpoint working" -ForegroundColor Green
    Write-Host "  Max upload: $($config.max_upload_mb) MB" -ForegroundColor White
} catch {
    Write-Host "✗ Config endpoint failed!" -ForegroundColor Red
    Write-Host "  Error: $($_.Exception.Message)" -ForegroundColor Red
}

# Test 4: Invalid NaN endpoint (should return 400, not 422)
Write-Host "`n[4/7] Testing /projects/NaN guard..." -ForegroundColor Yellow
try {
    $response = Invoke-WebRequest -Uri "$backendUrl/api/projects/NaN" -Method Get -TimeoutSec 5 -SkipHttpErrorCheck
    Write-Host "  Status: $($response.StatusCode)" -ForegroundColor White
    if ($response.StatusCode -eq 400) {
        Write-Host "✓ NaN guard working (400 Bad Request)" -ForegroundColor Green
    } elseif ($response.StatusCode -eq 422) {
        Write-Host "⚠ Returns 422 (backend processed NaN as valid)" -ForegroundColor Yellow
        Write-Host "  → Frontend guard should still prevent this" -ForegroundColor Yellow
    } else {
        Write-Host "✗ Unexpected status: $($response.StatusCode)" -ForegroundColor Red
    }
} catch {
    Write-Host "✗ Request failed: $($_.Exception.Message)" -ForegroundColor Red
}

# Test 5: Check Frontend Env
Write-Host "`n[5/7] Checking frontend environment..." -ForegroundColor Yellow
Write-Host "  Frontend URL: $frontendUrl" -ForegroundColor White
Write-Host "  Expected API URL: $backendUrl" -ForegroundColor White
Write-Host "  → Verify VITE_API_BASE_URL is set correctly in Vercel" -ForegroundColor Yellow

# Test 6: Database Migration Status (requires Render Shell access)
Write-Host "`n[6/7] Migration status..." -ForegroundColor Yellow
Write-Host "  → Check manually in Render Shell:" -ForegroundColor Yellow
Write-Host "    cd backend && alembic current" -ForegroundColor White
Write-Host "  Expected: aec4cb24b52b (head)" -ForegroundColor White

# Test 7: Summary
Write-Host "`n[7/7] Summary:" -ForegroundColor Yellow
Write-Host ""
Write-Host "If all tests passed:" -ForegroundColor Green
Write-Host "  → Open $frontendUrl in browser" -ForegroundColor White
Write-Host "  → Open DevTools Console (F12)" -ForegroundColor White
Write-Host "  → Should see ZERO errors" -ForegroundColor White
Write-Host ""
Write-Host "If backend tests failed:" -ForegroundColor Red
Write-Host "  1. Check Render Dashboard → Events for deployment status" -ForegroundColor White
Write-Host "  2. Check Render Dashboard → Logs for startup errors" -ForegroundColor White
Write-Host "  3. Verify environment variables are set" -ForegroundColor White
Write-Host "  4. Check if service is sleeping (free tier)" -ForegroundColor White
Write-Host ""
Write-Host "If CORS tests failed:" -ForegroundColor Red
Write-Host "  1. Verify ALLOWED_ORIGINS in Render includes $frontendUrl" -ForegroundColor White
Write-Host "  2. Check no trailing slashes in URLs" -ForegroundColor White
Write-Host "  3. Verify middleware is configured in main.py" -ForegroundColor White
Write-Host ""
Write-Host "Common Issues:" -ForegroundColor Yellow
Write-Host "  - Backend sleeping: Upgrade plan or set up keep-alive monitor" -ForegroundColor White
Write-Host "  - Migration failed: Run 'alembic upgrade head' in Render Shell" -ForegroundColor White
Write-Host "  - Import error: Check Render logs for Python traceback" -ForegroundColor White
Write-Host "  - Database URL wrong: Verify DATABASE_URL env var" -ForegroundColor White
Write-Host ""
Write-Host "=== Diagnostic Complete ===" -ForegroundColor Cyan
Write-Host ""
