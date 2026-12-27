"""Firefox and WebKit, through Selenium."""
from common import *
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains

def make(n):
    if n=='firefox':
        o=webdriver.FirefoxOptions(); o.binary_location=os.environ.get('FIREFOX', '/usr/bin/firefox'); o.add_argument('-headless')
        return webdriver.Firefox(options=o,service=webdriver.FirefoxService(os.environ.get('GECKODRIVER', '/usr/bin/geckodriver')))
    o=webdriver.WebKitGTKOptions(); o.binary_location=os.environ.get('MINIBROWSER', '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'); o.add_argument('--automation')
    o.set_capability('browserName','MiniBrowser')
    return webdriver.WebKitGTK(options=o,service=webdriver.WebKitGTKService('/usr/bin/WebKitWebDriver'))
