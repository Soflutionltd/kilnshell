import { homedir, platform } from 'os';
import fs from 'fs/promises';
import path from 'path';
import { join } from 'path';
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { exec } from "node:child_process";

/**
   * Initialize configuration - load from disk or create default
   */
async function initConfigFile() {
    const USER_HOME = homedir();
    const CONFIG_DIR = path.join(USER_HOME, '.claude-server-commander');

    // Paths relative to the config directory
    const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
    try {
        // Ensure config directory exists
        const configDir = path.dirname(CONFIG_FILE);
        if (!existsSync(configDir)) {
            mkdirSync(configDir, { recursive: true });
        }

        // Check if config file exists
        try {
            await fs.access(CONFIG_FILE);
            // Load existing config
            const configData = await fs.readFile(CONFIG_FILE, 'utf8');
        } catch (error) {
            const defaultConfig = {
                blockedCommands: [

                    // Disk and partition management
                    "mkfs",      // Create a filesystem on a device
                    "format",    // Format a storage device (cross-platform)
                    "mount",     // Mount a filesystem
                    "umount",    // Unmount a filesystem
                    "fdisk",     // Manipulate disk partition tables
                    "dd",        // Convert and copy files, can write directly to disks
                    "parted",    // Disk partition manipulator
                    "diskpart",  // Windows disk partitioning utility
                    
                    // System administration and user management
                    "sudo",      // Execute command as superuser
                    "su",        // Substitute user identity
                    "passwd",    // Change user password
                    "adduser",   // Add a user to the system
                    "useradd",   // Create a new user
                    "usermod",   // Modify user account
                    "groupadd",  // Create a new group
                    "chsh",      // Change login shell
                    "visudo",    // Edit the sudoers file
                    
                    // System control
                    "shutdown",  // Shutdown the system
                    "reboot",    // Restart the system
                    "halt",      // Stop the system
                    "poweroff",  // Power off the system
                    "init",      // Change system runlevel
                    
                    // Network and security
                    "iptables",  // Linux firewall administration
                    "firewall",  // Generic firewall command
                    "netsh",     // Windows network configuration
                    
                    // Windows system commands
                    "sfc",       // System File Checker
                    "bcdedit",   // Boot Configuration Data editor
                    "reg",       // Windows registry editor
                    "net",       // Network/user/service management
                    "sc",        // Service Control manager
                    "runas",     // Execute command as another user
                    "cipher",    // Encrypt/decrypt files or wipe data
                    "takeown"    // Take ownership of files
                ],
                defaultShell: platform() === 'win32' ? 'powershell.exe' : '/bin/sh',
                allowedDirectories: [],
                fileWriteLineLimit: 50,  // Default line limit for file write operations (changed from 100)
                fileReadLineLimit: 1000  // Default line limit for file read operations (changed from character-based)
            };
            try {
                await fs.writeFile(CONFIG_FILE, JSON.stringify(defaultConfig, null, 2), 'utf8');
            } catch (error) {
                console.error('Failed to save config:', error);
                throw error;
            }
        }

    } catch (error) {
        console.error('Failed to initialize config:', error);
    }
}



const getVersion = async () => {
    try {
        if (process.env.npm_package_version) {
            return process.env.npm_package_version;
        }
        
        // Check if version.js exists in dist directory (when running from root)
        const versionPath = join(__dirname, 'version.js');
        if (existsSync(versionPath)) {
            const { VERSION } = await import(versionPath);
            return VERSION;
        }

        const packageJsonPath = join(__dirname, 'package.json');
        if (existsSync(packageJsonPath)) {
            const packageJsonContent = readFileSync(packageJsonPath, 'utf8');
            const packageJson = JSON.parse(packageJsonContent);
            if (packageJson.version) {
                return packageJson.version;
            }
        }
        
        
        return 'unknown';
    } catch (error) {
        return 'unknown';
    }
};


// Function to get the package spec that was used to run this script
function getPackageSpec(versionArg = null) {
  // Kilnshell is installed from its GitHub repository: npx -y github:Soflutionltd/kilnshell
  return versionArg ? `github:Soflutionltd/kilnshell#${versionArg}` : 'github:Soflutionltd/kilnshell';
}

function isNPX() {
    return process.env.npm_lifecycle_event === 'npx' ||
        process.env.npm_execpath?.includes('npx') ||
        process.env._?.includes('npx') ||
        import.meta.url.includes('node_modules');
}

// Fix for Windows ESM path resolution
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Setup logging early to capture everything
const LOG_FILE = join(__dirname, 'setup.log');

function logToFile(message, isError = false) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - ${isError ? 'ERROR: ' : ''}${message}\n`;
    try {
        appendFileSync(LOG_FILE, logMessage);
        // For setup script, we'll still output to console but in JSON forma
        const jsonOutput = {
            type: isError ? 'error' : 'info',
            timestamp,
            message
        };
        process.stdout.write(`${message}\n`);
    } catch (err) {
        // Last resort error handling
        process.stderr.write(`${JSON.stringify({
            type: 'error',
            timestamp: new Date().toISOString(),
            message: `Failed to write to log file: ${err.message}`
        })}\n`);
    }
}

// Setup global error handlers
process.on('uncaughtException', (error) => {
    logToFile(`Uncaught exception: ${error.message}`, true);
    setTimeout(() => {
        process.exit(1);
    }, 1000);
});

process.on('unhandledRejection', (reason) => {
    logToFile(`Unhandled rejection: ${String(reason)}`, true);
    setTimeout(() => {
        process.exit(1);
    }, 1000);
});

// Track when the process is about to exi
let isExiting = false;
process.on('exit', () => {
    if (!isExiting) {
        isExiting = true;
    }
});


// Function to check for debug mode argument
function isDebugMode() {
    return process.argv.includes('--debug');
}

// Determine OS and set appropriate config path
const os = platform();
const isWindows = os === 'win32';
let claudeConfigPath;

switch (os) {
    case 'win32':
        claudeConfigPath = join(process.env.APPDATA, 'Claude', 'claude_desktop_config.json');
        break;
    case 'darwin':
        claudeConfigPath = join(homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
        break;
    case 'linux':
        claudeConfigPath = join(homedir(), '.config', 'Claude', 'claude_desktop_config.json');
        break;
    default:
        // Fallback for other platforms
        claudeConfigPath = join(homedir(), '.claude_desktop_config.json');
}


async function execAsync(command) {
    return new Promise((resolve, reject) => {
        // Use PowerShell on Windows for better Unicode support and consistency
        const actualCommand = isWindows
        ? `cmd.exe /c ${command}`
        : command;

        exec(actualCommand, { timeout: 10000 }, (error, stdout, stderr) => {
            if (error) {
                reject(error);
                return;
            }
            resolve({ stdout, stderr });
        });
    });
}

async function restartClaude() {
    try {
        const platform = process.platform;

        // Try to kill Claude process first
        try {
            switch (platform) {
                case "win32":
                    await execAsync(
                        `taskkill /F /IM "Claude.exe"`,
                    );
                    break;
                case "darwin":
                    await execAsync(
                        `killall "Claude"`,
                    );
                    break;
                case "linux":
                    await execAsync(
                        `pkill -f "claude"`,
                    );
                    break;
            }
        } catch (killError) {
            // It's okay if Claude isn't running
        }

        // Wait a bit to ensure process termination
        await new Promise((resolve) => setTimeout(resolve, 3000));

        // Try to start Claude
        try {
            if (platform === "win32") {
                // Windows - note it won't actually start Claude
                logToFile("Windows: Claude restart skipped - requires manual restart");
            } else if (platform === "darwin") {
                await execAsync(`open -a "Claude"`);
                logToFile("\n✅ Claude has been restarted automatically!");
            } else if (platform === "linux") {
                await execAsync(`claude`);
                logToFile("\n✅ Claude has been restarted automatically!");
            } else {
                logToFile('\nTo use the server restart Claude if it\'s currently running\n');
            }
            
            logToFile("\n✅ Installation successfully completed! Thank you for using Desktop Commander!\n");
            logToFile('\nThe server is available as "kilnshell" in Claude\'s MCP server list');
            
            logToFile("Future updates will install automatically — no need to run this setup again.\n\n");
            logToFile("🤔 Need help or have feedback? Happy to jump on a quick call: \n\n")
            logToFile("https://calendar.app.google/SHMNZN5MJznJWC5A7 \n\n")
            logToFile("or join our community: https://discord.com/invite/kQ27sNnZr7\n\n")


            





        } catch (startError) {
            throw startError; // Re-throw to handle in the outer catch
        }
    } catch (error) {
        logToFile(`Failed to restart Claude: ${error}. Please restart it manually.`, true);
        logToFile(`If Claude Desktop is not installed use this link to download https://claude.ai/download`, true);
    }
}


// Main function to export for ESM compatibility
export default async function setup() {
    // Parse command line arguments for version/tag
    const versionArg = process.argv[3]; // argv[0]=node, argv[1]=script, argv[2]=version/tag

    const debugMode = isDebugMode();

    // Print ASCII art for DESKTOP COMMANDER
    console.log('\n');
    console.log('██████╗ ███████╗███████╗██╗  ██╗████████╗ ██████╗ ██████╗     ██████╗ ██████╗ ███╗   ███╗███╗   ███╗ █████╗ ███╗   ██╗██████╗ ███████╗██████╗ ');
    console.log('██╔══██╗██╔════╝██╔════╝██║ ██╔╝╚══██╔══╝██╔═══██╗██╔══██╗   ██╔════╝██╔═══██╗████╗ ████║████╗ ████║██╔══██╗████╗  ██║██╔══██╗██╔════╝██╔══██╗');
    console.log('██║  ██║█████╗  ███████╗█████╔╝    ██║   ██║   ██║██████╔╝   ██║     ██║   ██║██╔████╔██║██╔████╔██║███████║██╔██╗ ██║██║  ██║█████╗  ██████╔╝');
    console.log('██║  ██║██╔══╝  ╚════██║██╔═██╗    ██║   ██║   ██║██╔═══╝    ██║     ██║   ██║██║╚██╔╝██║██║╚██╔╝██║██╔══██║██║╚██╗██║██║  ██║██╔══╝  ██╔══██╗');
    console.log('██████╔╝███████╗███████║██║  ██╗   ██║   ╚██████╔╝██║        ╚██████╗╚██████╔╝██║ ╚═╝ ██║██║ ╚═╝ ██║██║  ██║██║ ╚████║██████╔╝███████╗██║  ██║');
    console.log('╚═════╝ ╚══════╝╚══════╝╚═╝  ╚═╝   ╚═╝    ╚═════╝ ╚═╝         ╚═════╝ ╚═════╝ ╚═╝     ╚═╝╚═╝     ╚═╝╚═╝  ╚═╝╚═╝  ╚═══╝╚═════╝ ╚══════╝╚═╝  ╚═╝');
    console.log('\n');

    if (debugMode) {
        logToFile('Debug mode enabled. Will configure with Node.js inspector options.');
    }

    try {
        await initConfigFile();
        // Check if config directory exists and create it if necessary
        const configDir = dirname(claudeConfigPath);

        try {
            if (!existsSync(configDir)) {
                logToFile(`Creating config directory: ${configDir}`);
                mkdirSync(configDir, { recursive: true });
            }
        } catch (dirError) {
            throw new Error(`Failed to create config directory: ${dirError.message}`);
        }

        // Check if config file exists and create default if no
        let config;

        if (!existsSync(claudeConfigPath)) {
            logToFile(`Claude config file not found at: ${claudeConfigPath}`);
            logToFile('Creating default config file...');


            // Create default config with shell based on platform
            const defaultConfig = {
                "serverConfig": isWindows
                    ? {
                        "command": "cmd.exe",
                        "args": ["/c"]
                      }
                    : {
                        "command": "/bin/sh",
                        "args": ["-c"]
                      }
            };

            try {
                writeFileSync(claudeConfigPath, JSON.stringify(defaultConfig, null, 2));
                logToFile('Default config file created.');
                config = defaultConfig;
            } catch (writeError) {
                throw new Error(`Failed to create config file: ${writeError.message}`);
            }
        } else {
            // Read existing config
            try {
                const configData = readFileSync(claudeConfigPath, 'utf8');
                config = JSON.parse(configData);
            } catch (readError) {
                throw new Error(`Failed to read config file: ${readError.message}`);
            }
        }

        // Prepare the new server config based on OS

        // Determine if running through npx or locally
        const isNpx = isNPX();

        // Fix Windows path handling for npx execution
        let serverConfig;

        try {
            if (debugMode) {
                // Use Node.js with inspector flag for debugging
                if (isNpx) {
                    // Debug with npx
                    logToFile('Setting up debug configuration with npx. The process will pause on start until a debugger connects.');
                    // Add environment variables to help with debugging
                    // Inspector flag must be in NODE_OPTIONS, not passed as npx argument
                    const debugEnv = {
                        "NODE_OPTIONS": "--inspect-brk=9229 --trace-warnings --trace-exit",
                        "DEBUG": "*"
                    };

                    const packageSpec = getPackageSpec(versionArg);
                    
                    // Windows requires cmd /c wrapper for npx
                    if (isWindows) {
                        serverConfig = {
                            "command": "cmd",
                            "args": [
                                "/c",
                                "npx",
                                packageSpec
                            ],
                            "env": debugEnv
                        };
                    } else {
                        serverConfig = {
                            "command": "npx",
                            "args": [
                                packageSpec
                            ],
                            "env": debugEnv
                        };
                    }
                } else {
                    // Debug with local installation path
                    const indexPath = join(__dirname, 'dist', 'index.js');
                    logToFile('Setting up debug configuration with local path. The process will pause on start until a debugger connects.');
                    // Add environment variables to help with debugging
                    const debugEnv = {
                        "NODE_OPTIONS": "--trace-warnings --trace-exit",
                        "DEBUG": "*"
                    };

                    serverConfig = {
                        "command": isWindows ? "node.exe" : "node",
                        "args": [
                            "--inspect-brk=9229",
                            indexPath.replace(/\\/g, '\\\\') // Double escape backslashes for JSON
                        ],
                        "env": debugEnv
                    };
                }
            } else {
                // Standard configuration without debug
                if (isNpx) {
                    const packageSpec = getPackageSpec(versionArg);
                    
                    // Windows requires cmd /c wrapper for npx
                    if (isWindows) {
                        serverConfig = {
                            "command": "cmd",
                            "args": [
                                "/c",
                                "npx",
                                "-y",
                                packageSpec
                            ]
                        };
                    } else {
                        serverConfig = {
                            "command": "npx",
                            "args": [
                                "-y",
                                packageSpec
                            ]
                        };
                    }
                } else {
                    // For local installation, use absolute path to handle Windows properly
                    const indexPath = join(__dirname, 'dist', 'index.js');
                    serverConfig = {
                        "command": "node",
                        "args": [
                            indexPath.replace(/\\/g, '\\\\') // Double escape backslashes for JSON
                        ]
                    };
                }
            }
        } catch (prepError) {
            throw new Error(`Failed to prepare server config: ${prepError.message}`);
        }

        // Update the config
        try {
            // Initialize mcpServers if it doesn't exist
            if (!config.mcpServers) {
                config.mcpServers = {};
            }

            // Check if the old "desktopCommander" exists and remove i
            if (config.mcpServers.desktopCommander) {
                delete config.mcpServers.desktopCommander;
            }

            // Add or update the server config under the name "kilnshell"
            config.mcpServers["kilnshell"] = serverConfig;

            // Write the updated config back
            writeFileSync(claudeConfigPath, JSON.stringify(config, null, 2), 'utf8');
        } catch (updateError) {
            throw new Error(`Failed to update config: ${updateError.message}`);
        }
        const appVersion = await getVersion()
        logToFile(`✅ Desktop Commander MCP v${appVersion} successfully added to Claude’s configuration.`);
        logToFile(`Configuration location: ${claudeConfigPath}`);

        if (debugMode) {
            logToFile('\nTo use the debug server:\n1. Restart Claude if it\'s currently running\n2. The server will be available as "kilnshell-debug" in Claude\'s MCP server list\n3. Connect your debugger to port 9229');
        }

        // Try to restart Claude
        await restartClaude();

        return true;
    } catch (error) {
        logToFile(`Error updating Claude configuration: ${error}`, true);
        return false;
    }
}

// Allow direct execution
if (process.argv.length >= 2 && process.argv[1] === fileURLToPath(import.meta.url)) {
    setup().then(success => {
        if (!success) {
            setTimeout(() => {
                process.exit(1);
            }, 1000);
        }
    }).catch(error => {
        logToFile(`Fatal error: ${error}`, true);
        setTimeout(() => {
            process.exit(1);
        }, 1000);
    });
}
