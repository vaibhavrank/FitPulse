# Ubuntu 26.0.1 Environment Setup Guide (From Scratch)

Follow these terminal commands in order on your fresh Ubuntu 26.0.1 system before opening any IDE.

## 1. System Update & Essential CLI Utilities
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y \
  git curl wget unzip jq ca-certificates gnupg lsb-release \
  build-essential software-properties-common postgresql-client
```

## 2. Install Docker Engine & Docker Compose v2
```bash
# Add Docker's official GPG key
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

# Add the repository to Apt sources (uses noble/plucky/resolute codename fallback if 26.0.1 repo is syncing)
UBUNTU_CODENAME=$(. /etc/os-release && echo "$VERSION_CODENAME")
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  ${UBUNTU_CODENAME} stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Allow running docker without sudo
sudo usermod -aG docker $USER
newgrp docker

# Verify installation
docker --version
docker compose version
```

## 3. Install Python 3 & Virtual Environment Tools (For FastAPI)
```bash
sudo apt install -y python3 python3-venv python3-pip python3-dev
python3 --version

# Install uv (ultra-fast Python package & venv manager)
curl -LsSf https://astral.sh/uv/install.sh | sh
source $HOME/.local/bin/env
uv --version
```

## 4. Install Java 21 LTS & Maven (For Spring Boot 3.3+)
```bash
sudo apt install -y openjdk-21-jdk maven
java -version
mvn -version
```
*(Optional)* Set `JAVA_HOME` permanently in `~/.bashrc`:
```bash
echo 'export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64' >> ~/.bashrc
echo 'export PATH=$JAVA_HOME/bin:$PATH' >> ~/.bashrc
source ~/.bashrc
```

## 5. Install IDEs (VS Code + IntelliJ IDEA Community)
```bash
# Install VS Code via Snap
sudo snap install code --classic

# Install IntelliJ IDEA Community Edition via Snap
sudo snap install intellij-idea-community --classic

# Install essential VS Code extensions via CLI
code --install-extension ms-python.python
code --install-extension ms-python.vscode-pylance
code --install-extension ms-azuretools.vscode-docker
code --install-extension redhat.vscode-yaml
code --install-extension mtxr.sqltools
code --install-extension mtxr.sqltools-driver-pg
```

## 6. Scaffold Project Workspace & Open VS Code
```bash
mkdir -p ~/projects/fitquest-event-driven/{contracts/schemas,docs,infra/postgres/init,services/ingestion-fastapi,services/scoring-springboot}
cd ~/projects/fitquest-event-driven
git init -b main
code .
```