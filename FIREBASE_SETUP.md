# WordStep Firebase 동기화 설정

이 버전은 기존 WordStep 웹앱의 학습 데이터를 Firebase Firestore에 저장하고,
Firebase Authentication의 이메일/비밀번호 계정을 이용해 여러 기기에서 같은 데이터를 사용하도록 구성되어 있습니다.

## 1. Firebase 프로젝트 만들기

1. Firebase Console에서 새 프로젝트를 만듭니다.
2. 프로젝트에 웹 앱을 추가합니다.
3. 웹 앱 추가 후 표시되는 `firebaseConfig` 값을 복사합니다.
4. Authentication에서 `Sign-in method`로 들어갑니다.
5. `이메일/비밀번호` 제공업체를 활성화합니다.
6. Firestore Database를 생성합니다.
7. `firestore.rules`의 규칙을 Firestore Rules에 그대로 적용합니다.

## 2. firebase-config.js 수정

`firebase-config.js`를 열어 `YOUR_...` 부분을 Firebase에서 받은 값으로 교체합니다.

예시는 다음 형태입니다.

const firebaseConfig = {
  apiKey: "...",
  authDomain: "...firebaseapp.com",
  projectId: "...",
  storageBucket: "...",
  messagingSenderId: "...",
  appId: "..."
};

이 프로젝트에서는 `window.firebaseConfig = {...}` 형태를 사용하므로
객체 바깥의 `window.firebaseConfig`는 유지해야 합니다.

## 3. GitHub Pages

수정된 프로젝트 전체를 GitHub 저장소에 업로드합니다.

GitHub Pages 주소로 접속한 뒤 회원가입을 하고,
PC와 휴대폰에서 같은 이메일/비밀번호로 로그인하면 동일한 학습 데이터를 사용합니다.

## 4. 기존 데이터

기존 버전이 브라우저의 localStorage에 저장해 둔 데이터가 있으면,
새 계정의 Firebase 데이터가 아직 없을 때 해당 기기의 기존 폴더 데이터를
첫 Firebase 데이터로 이전하도록 구성되어 있습니다.

주의:
- Firebase에 이미 데이터가 있는 계정은 Firebase 데이터가 우선합니다.
- 서로 다른 기기의 기존 localStorage 데이터를 자동으로 합치는 기능은 포함하지 않았습니다.
- 따라서 기존 데이터를 여러 기기에 따로 만들어 둔 경우에는 먼저 한 기기의 데이터를 계정에 올린 뒤 사용하세요.

## 5. 보안

Firebase 웹 설정값 자체는 브라우저에 포함되어 공개되어도 정상입니다.
대신 Firestore Rules가 반드시 설정되어 있어야 합니다.

현재 규칙은 로그인한 사용자가 자기 UID에 해당하는 문서만 읽고 쓸 수 있도록 제한합니다.
