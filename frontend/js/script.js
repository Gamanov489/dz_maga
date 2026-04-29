// Глобальные переменные
let connections = {};
let websockets = {};
let cameraCount = 2;
let notifications = [];
let nextNotificationId = 1;

// DOM элементы
let videoGrid, notificationsList, notificationsBadge, notificationsPanel;

// Инициализация при загрузке
document.addEventListener('DOMContentLoaded', () => {
    // Получаем элементы
    videoGrid = document.getElementById('videoGrid');
    notificationsList = document.getElementById('notificationsList');
    notificationsBadge = document.getElementById('notificationsBadge');
    notificationsPanel = document.getElementById('notificationsPanel');
    
    // Кнопки - проверяем их существование
    const togglePanelBtn = document.getElementById('togglePanel');
    const clearAllBtn = document.getElementById('clearAllNotifications');
    const toggleNotificationsBtn = document.getElementById('toggleNotificationsBtn');
    const connectAllBtn = document.getElementById('connectAllBtn');
    const disconnectAllBtn = document.getElementById('disconnectAllBtn');
    const modalCloseBtn = document.querySelector('.modal-close');
    const markFalseBtn = document.getElementById('markFalse');
    const markTrueBtn = document.getElementById('markTrue');
    
    // Назначаем обработчики только если элементы существуют
    if (togglePanelBtn) togglePanelBtn.addEventListener('click', togglePanel);
    if (clearAllBtn) clearAllBtn.addEventListener('click', clearAllNotifications);
    if (toggleNotificationsBtn) toggleNotificationsBtn.addEventListener('click', togglePanel);
    if (connectAllBtn) connectAllBtn.addEventListener('click', connectAllCameras);
    if (disconnectAllBtn) disconnectAllBtn.addEventListener('click', disconnectAllCameras);
    if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeModal);
    if (markFalseBtn) markFalseBtn.addEventListener('click', () => markNotification(false));
    if (markTrueBtn) markTrueBtn.addEventListener('click', () => markNotification(true));
    
    // Создаем сетку с 2 камерами
    createCameraGrid(cameraCount);
    
    // Автоматическое подключение
    setTimeout(() => connectAllCameras(), 1000);
});

// Создание сетки камер
function createCameraGrid(count) {
    if (!videoGrid) return;
    
    videoGrid.innerHTML = '';
    videoGrid.className = 'video-grid';
    
    for (let i = 1; i <= count; i++) {
        const container = document.createElement('div');
        container.className = 'video-container';
        container.id = `container${i}`;
        
        container.innerHTML = `
            <video id="remoteVideo${i}" autoplay playsinline muted></video>
            <div class="video-overlay" id="status${i}">Ожидание</div>
            <div class="video-buttons">
                <button class="expand-btn" data-camera="${i}">⤢</button>
                <button class="reconnect-btn" data-camera="${i}">🔄</button>
            </div>
        `;
        
        videoGrid.appendChild(container);
    }
    
    // Назначаем обработчики для кнопок
    document.querySelectorAll('.expand-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const cameraId = parseInt(btn.dataset.camera);
            toggleExpand(cameraId);
        });
    });
    
    document.querySelectorAll('.reconnect-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const cameraId = parseInt(btn.dataset.camera);
            reconnectCamera(cameraId);
        });
    });
}

// Подключение камеры
async function connectCamera(streamId) {
    updateStatus(streamId, 'Подключение...', 'connecting');
    
    if (websockets[streamId]) {
        websockets[streamId].close();
    }
    
    const ws = new WebSocket(`ws://localhost:8080/ws/${streamId}`);
    websockets[streamId] = ws;
    
    ws.onopen = () => {
        console.log(`WebSocket подключен к камере ${streamId}`);
        updateStatus(streamId, 'Ожидание видео...', 'connecting');
    };
    
    ws.onmessage = async (evt) => {
        const data = JSON.parse(evt.data);
        
        if (data.type === "offer") {
            await handleOffer(streamId, data);
        } else if (data.type === "weapon_detection") {
            console.log(`🔫 Получена детекция для камеры ${streamId}:`, data);
            addWeaponNotification(data);
        } else if (data.detection) {
            addNotification(data.detection, streamId);
        }
    };
    
    ws.onclose = () => {
        updateStatus(streamId, 'Отключено', 'error');
        if (connections[streamId]) {
            connections[streamId].close();
            delete connections[streamId];
        }
        delete websockets[streamId];
    };
    
    ws.onerror = () => {
        updateStatus(streamId, 'Ошибка', 'error');
    };
}

// WebRTC обработка
async function handleOffer(streamId, offer) {
    updateStatus(streamId, 'Настройка WebRTC...', 'connecting');
    
    try {
        const pc = new RTCPeerConnection({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
        });
        connections[streamId] = pc;
        
        const video = document.getElementById(`remoteVideo${streamId}`);
        
        pc.ontrack = (event) => {
            updateStatus(streamId, '✅ Стриминг', 'connected');
            if (video.srcObject !== event.streams[0]) {
                if (video.srcObject) {
                    video.srcObject.getTracks().forEach(track => track.stop());
                }
                video.srcObject = event.streams[0];
                video.play().catch(e => console.log('Auto-play error:', e));
            }
        };
        
        pc.onicecandidate = (event) => {
            if (event.candidate === null && websockets[streamId]) {
                websockets[streamId].send(JSON.stringify(pc.localDescription));
            }
        };
        
        await pc.setRemoteDescription(offer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        
    } catch (error) {
        updateStatus(streamId, 'Ошибка WebRTC', 'error');
        console.error(error);
    }
}

// Обновление статуса
function updateStatus(streamId, message, statusType) {
    const statusElement = document.getElementById(`status${streamId}`);
    if (statusElement) {
        statusElement.textContent = message;
        statusElement.className = `video-overlay status-${statusType}`;
    }
}

// Подключение всех камер
async function connectAllCameras() {
    for (let i = 1; i <= cameraCount; i++) {
        setTimeout(() => connectCamera(i), i * 200);
    }
}

// Отключение всех камер
function disconnectAllCameras() {
    for (let i = 1; i <= cameraCount; i++) {
        if (websockets[i]) {
            websockets[i].close();
        }
    }
}

// Расширение видео
function toggleExpand(cameraId) {
    const container = document.getElementById(`container${cameraId}`);
    if (!container) return;
    
    container.classList.toggle('expanded');
    
    const video = document.getElementById(`remoteVideo${cameraId}`);
    if (container.classList.contains('expanded')) {
        if (video) video.controls = true;
        const escHandler = (e) => {
            if (e.key === 'Escape') {
                toggleExpand(cameraId);
                document.removeEventListener('keydown', escHandler);
            }
        };
        document.addEventListener('keydown', escHandler);
    } else {
        if (video) video.controls = false;
    }
}

// Переподключение камеры
async function reconnectCamera(streamId) {
    console.log(`🔄 Переподключение камеры ${streamId}...`);
    updateStatus(streamId, 'Переподключение...', 'connecting');
    
    if (websockets[streamId]) {
        websockets[streamId].close();
        delete websockets[streamId];
    }
    if (connections[streamId]) {
        connections[streamId].close();
        delete connections[streamId];
    }
    
    setTimeout(() => connectCamera(streamId), 1000);
}

// Добавление уведомления о найденном оружии
function addWeaponNotification(detectionData) {
    const { camera_id, camera_name, detections, timestamp } = detectionData;
    
    for (const det of detections) {
        const notificationId = nextNotificationId++;
        const notificationTime = new Date(timestamp * 1000).toLocaleTimeString();
        
        const notification = {
            id: notificationId,
            camera_id: camera_id,
            camera_name: camera_name,
            object: det.class_name,
            confidence: det.confidence,
            time: notificationTime,
            timestamp: timestamp,
            read: false,
            type: 'weapon_detection'
        };
        
        notifications.unshift(notification);
        updateNotificationsList();
        updateBadge();
        highlightCameraContainer(camera_id);
    }
}

// Добавление обычного уведомления (симуляция)
function addNotification(detection, cameraId) {
    const notification = {
        id: nextNotificationId++,
        object: detection.object || 'Неизвестный объект',
        confidence: detection.confidence || Math.random() * 0.5 + 0.5,
        camera: cameraId,
        time: new Date().toLocaleTimeString(),
        read: false,
        type: 'simulation'
    };
    
    notifications.unshift(notification);
    updateNotificationsList();
    updateBadge();
}

// Обновление списка уведомлений
function updateNotificationsList() {
    if (!notificationsList) return;
    
    if (notifications.length === 0) {
        notificationsList.innerHTML = `
            <div class="empty-state">
                <span class="icon">✅</span>
                <p>Нет уведомлений</p>
                <small>Обнаруженные объекты появятся здесь</small>
            </div>
        `;
        return;
    }
    
    notificationsList.innerHTML = notifications.map(notif => {
        const icon = notif.type === 'weapon_detection' ? '🔫' : '🔍';
        const borderColor = notif.type === 'weapon_detection' ? '#e74c3c' : '#f39c12';
        const cameraName = notif.camera_name || `Камера ${notif.camera}`;
        
        return `
            <div class="notification-item ${notif.read ? '' : 'unread'}" style="border-left-color: ${borderColor}" onclick="openNotification(${notif.id})">
                <div class="notification-header">
                    <span class="notification-object">
                        <span class="icon">${icon}</span> 
                        ${notif.object}
                    </span>
                    <span class="notification-time">${notif.time}</span>
                </div>
                <div class="notification-camera">${cameraName}</div>
                <div class="notification-confidence">Уверенность: ${(notif.confidence * 100).toFixed(1)}%</div>
                <div class="notification-actions" onclick="event.stopPropagation()">
                    <button class="btn-confirm" onclick="confirmNotification(${notif.id})">✅ Подтвердить</button>
                    <button class="btn-reject" onclick="rejectNotification(${notif.id})">❌ Отклонить</button>
                </div>
            </div>
        `;
    }).join('');
}

// Открытие уведомления
let currentNotificationId = null;

function openNotification(notificationId) {
    const notification = notifications.find(n => n.id === notificationId);
    if (!notification) return;
    
    currentNotificationId = notificationId;
    notification.read = true;
    updateNotificationsList();
    updateBadge();
    
    const modal = document.getElementById('notificationModal');
    if (!modal) return;
    
    document.getElementById('detectionObject').textContent = notification.object;
    document.getElementById('detectionCamera').textContent = notification.camera_name || `Камера ${notification.camera}`;
    document.getElementById('detectionTime').textContent = notification.time;
    document.getElementById('detectionConfidence').textContent = `${(notification.confidence * 100).toFixed(1)}%`;
    
    modal.classList.add('active');
}

function closeModal() {
    const modal = document.getElementById('notificationModal');
    if (modal) modal.classList.remove('active');
    currentNotificationId = null;
}

function markNotification(isTrue) {
    if (currentNotificationId) {
        if (isTrue) {
            confirmNotification(currentNotificationId);
        } else {
            rejectNotification(currentNotificationId);
        }
        closeModal();
    }
}

function confirmNotification(notificationId) {
    const index = notifications.findIndex(n => n.id === notificationId);
    if (index !== -1) {
        notifications.splice(index, 1);
        updateNotificationsList();
        updateBadge();
    }
}

function rejectNotification(notificationId) {
    const index = notifications.findIndex(n => n.id === notificationId);
    if (index !== -1) {
        notifications.splice(index, 1);
        updateNotificationsList();
        updateBadge();
    }
}

function clearAllNotifications() {
    if (confirm('Очистить все уведомления?')) {
        notifications = [];
        nextNotificationId = 1;
        updateNotificationsList();
        updateBadge();
    }
}

function updateBadge() {
    if (!notificationsBadge) return;
    const unreadCount = notifications.filter(n => !n.read).length;
    notificationsBadge.textContent = unreadCount;
    notificationsBadge.style.display = unreadCount > 0 ? 'inline-block' : 'none';
}

function togglePanel() {
    if (notificationsPanel) {
        notificationsPanel.classList.toggle('collapsed');
    }
}

function highlightCameraContainer(cameraId) {
    const container = document.getElementById(`container${cameraId}`);
    if (container) {
        container.classList.add('weapon-detected');
        setTimeout(() => {
            container.classList.remove('weapon-detected');
        }, 3000);
    }
}

// Глобальные функции для onclick
window.toggleExpand = toggleExpand;
window.openNotification = openNotification;
window.confirmNotification = confirmNotification;
window.rejectNotification = rejectNotification;
window.reconnectCamera = reconnectCamera;
window.connectAllCameras = connectAllCameras;
window.disconnectAllCameras = disconnectAllCameras;